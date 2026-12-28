DO $legacy_gear_provenance$
DECLARE
  c record;
  u record;
  b record;
  d jsonb;
  list jsonb;
  inv jsonb;
  out_inv jsonb;
  v jsonb;
  rem jsonb;
  ids text[];
  nid text;
  nm text;
  k integer;
  idx integer;
  q bigint;
  r bigint;
  kept bigint;
  want bigint;
  take bigint;
  avail bigint;
  shifted boolean;
  changed boolean;
  touched boolean;
  paths text[] := ARRAY['{equippedWeapons}', '{transformState,originalData,equippedWeapons}', '{equippedArmor}', '{equippedShield}'];
  kinds text[] := ARRAY['weapon', 'weapon', 'armor', 'shield'];
  chars integer := 0;
  freed bigint := 0;
  split integer := 0;
  unowned integer := 0;
  too_big integer := 0;
  backed bigint := 0;
  full_logs integer := 0;
BEGIN
  PERFORM 1 FROM "characters" ch
    WHERE EXISTS (
      SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(ch."data" -> 'inventory') = 'array' THEN ch."data" -> 'inventory' ELSE '[]'::jsonb END) AS e(v)
      WHERE jsonb_typeof(e.v -> 'ref') = 'object' AND e.v -> 'free' IS DISTINCT FROM 'true'::jsonb AND e.v -> 'starting' IS DISTINCT FROM 'true'::jsonb
    ) OR EXISTS (
      SELECT 1 FROM jsonb_array_elements(
        CASE WHEN jsonb_typeof(ch."data" -> 'equippedWeapons') = 'array' THEN ch."data" -> 'equippedWeapons' ELSE '[]'::jsonb END
        || CASE WHEN jsonb_typeof(ch."data" -> 'equippedArmor') = 'array' THEN ch."data" -> 'equippedArmor' ELSE '[]'::jsonb END
        || CASE WHEN jsonb_typeof(ch."data" #> '{transformState,originalData,equippedWeapons}') = 'array' THEN ch."data" #> '{transformState,originalData,equippedWeapons}' ELSE '[]'::jsonb END
        || CASE WHEN jsonb_typeof(ch."data" -> 'equippedShield') = 'object' THEN jsonb_build_array(ch."data" -> 'equippedShield') ELSE '[]'::jsonb END
      ) AS e(v)
      WHERE jsonb_typeof(e.v) = 'object' AND e.v -> 'owned' = 'true'::jsonb
    )
    ORDER BY ch."id"
    FOR UPDATE;

  CREATE TEMP TABLE legacy_gear_units (
    character_id integer NOT NULL,
    campaign_id integer,
    kind text NOT NULL,
    name text NOT NULL,
    held bigint NOT NULL,
    keep bigint NOT NULL DEFAULT 0,
    PRIMARY KEY (character_id, kind, name)
  ) ON COMMIT DROP;
  CREATE TEMP TABLE legacy_gear_spare (
    campaign_id integer NOT NULL,
    kind text NOT NULL,
    name text NOT NULL,
    spare bigint NOT NULL,
    PRIMARY KEY (campaign_id, kind, name)
  ) ON COMMIT DROP;

  INSERT INTO legacy_gear_units (character_id, campaign_id, kind, name, held)
  SELECT ch."id", ch."campaign_id", x.kind, x.name, sum(x.n)
  FROM "characters" ch
  CROSS JOIN LATERAL (
    SELECT w.kind, btrim(w.v ->> 'name') AS name, 1::bigint AS n
    FROM (
      SELECT 'weapon' AS kind, e.v FROM jsonb_array_elements(CASE WHEN jsonb_typeof(ch."data" -> 'equippedWeapons') = 'array' THEN ch."data" -> 'equippedWeapons' ELSE '[]'::jsonb END) AS e(v)
      UNION ALL
      SELECT 'weapon', e.v FROM jsonb_array_elements(
        CASE WHEN jsonb_typeof(ch."data" #> '{transformState,active}') = 'string' AND jsonb_typeof(ch."data" #> '{transformState,originalData,equippedWeapons}') = 'array'
             THEN ch."data" #> '{transformState,originalData,equippedWeapons}' ELSE '[]'::jsonb END) AS e(v)
      UNION ALL
      SELECT 'armor', e.v FROM jsonb_array_elements(CASE WHEN jsonb_typeof(ch."data" -> 'equippedArmor') = 'array' THEN ch."data" -> 'equippedArmor' ELSE '[]'::jsonb END) AS e(v)
      UNION ALL
      SELECT 'shield', ch."data" -> 'equippedShield' WHERE jsonb_typeof(ch."data" -> 'equippedShield') = 'object'
    ) AS w
    WHERE jsonb_typeof(w.v) = 'object' AND w.v -> 'owned' = 'true'::jsonb AND w.v -> 'starting' IS DISTINCT FROM 'true'::jsonb
      AND jsonb_typeof(w.v -> 'stashId') IS DISTINCT FROM 'number'
      AND jsonb_typeof(w.v -> 'name') = 'string' AND btrim(w.v ->> 'name') <> ''
    UNION ALL
    SELECT p.v #>> '{ref,kind}', btrim(p.v #>> '{ref,name}'),
      CASE
        WHEN jsonb_typeof(p.v -> 'quantity') = 'number' AND (p.v ->> 'quantity')::numeric = trunc((p.v ->> 'quantity')::numeric)
             AND (p.v ->> 'quantity')::numeric BETWEEN 1 AND 9999 THEN (p.v ->> 'quantity')::numeric::bigint
        WHEN jsonb_typeof(p.v -> 'quantity') = 'string' AND btrim(p.v ->> 'quantity') ~ '^[0-9]{1,4}$'
             AND btrim(p.v ->> 'quantity')::integer >= 1 THEN btrim(p.v ->> 'quantity')::bigint
        ELSE 1
      END
    FROM jsonb_array_elements(CASE WHEN jsonb_typeof(ch."data" -> 'inventory') = 'array' THEN ch."data" -> 'inventory' ELSE '[]'::jsonb END) AS p(v)
    WHERE jsonb_typeof(p.v) = 'object' AND jsonb_typeof(p.v -> 'ref') = 'object'
      AND p.v #>> '{ref,kind}' IN ('weapon', 'armor', 'shield')
      AND jsonb_typeof(p.v #> '{ref,name}') = 'string' AND btrim(p.v #>> '{ref,name}') <> ''
      AND p.v -> 'free' IS DISTINCT FROM 'true'::jsonb AND p.v -> 'starting' IS DISTINCT FROM 'true'::jsonb
  ) AS x
  GROUP BY ch."id", ch."campaign_id", x.kind, x.name;

  INSERT INTO legacy_gear_spare (campaign_id, kind, name, spare)
  SELECT l."campaign_id", l."kind", btrim(l."item_name"), sum(l."quantity")
  FROM "campaign_shop_log" l
  WHERE l."action" = 'buy' AND l."kind" IN ('weapon', 'armor', 'shield')
  GROUP BY l."campaign_id", l."kind", btrim(l."item_name");

  SELECT count(*) INTO full_logs FROM (
    SELECT l."campaign_id" FROM "campaign_shop_log" l GROUP BY l."campaign_id" HAVING count(*) >= 500
  ) AS f;

  FOR u IN SELECT * FROM legacy_gear_units ORDER BY character_id, kind, name LOOP
    want := u.held;
    FOR b IN
      SELECT l."campaign_id" AS campaign_id, sum(l."quantity") AS qty
      FROM "campaign_shop_log" l
      WHERE l."action" = 'buy' AND l."character_id" = u.character_id AND l."kind" = u.kind AND btrim(l."item_name") = u.name
      GROUP BY l."campaign_id"
      ORDER BY (l."campaign_id" IS NOT DISTINCT FROM u.campaign_id) DESC, l."campaign_id"
    LOOP
      EXIT WHEN want <= 0;
      take := least(want, b.qty);
      UPDATE legacy_gear_spare SET spare = spare - take WHERE campaign_id = b.campaign_id AND kind = u.kind AND name = u.name;
      UPDATE legacy_gear_units SET keep = keep + take WHERE character_id = u.character_id AND kind = u.kind AND name = u.name;
      want := want - take;
    END LOOP;
  END LOOP;

  FOR u IN SELECT * FROM legacy_gear_units WHERE keep < held AND campaign_id IS NOT NULL ORDER BY character_id, kind, name LOOP
    SELECT s.spare INTO avail FROM legacy_gear_spare s WHERE s.campaign_id = u.campaign_id AND s.kind = u.kind AND s.name = u.name;
    take := least(coalesce(avail, 0), u.held - u.keep);
    IF take > 0 THEN
      UPDATE legacy_gear_spare SET spare = spare - take WHERE campaign_id = u.campaign_id AND kind = u.kind AND name = u.name;
      UPDATE legacy_gear_units SET keep = keep + take WHERE character_id = u.character_id AND kind = u.kind AND name = u.name;
    END IF;
  END LOOP;

  SELECT coalesce(sum(keep), 0) INTO backed FROM legacy_gear_units;

  FOR c IN
    SELECT ch."id", ch."data" FROM "characters" ch
    WHERE ch."id" IN (SELECT character_id FROM legacy_gear_units WHERE keep < held)
    ORDER BY ch."id"
  LOOP
    d := c."data";
    SELECT jsonb_object_agg(kind || chr(31) || name, keep) INTO rem FROM legacy_gear_units WHERE character_id = c."id";
    shifted := jsonb_typeof(d #> '{transformState,active}') = 'string';
    changed := false;

    FOR k IN 1 .. 4 LOOP
      CONTINUE WHEN k = 2 AND NOT shifted;
      IF k = 4 THEN
        list := CASE WHEN jsonb_typeof(d -> 'equippedShield') = 'object' THEN jsonb_build_array(d -> 'equippedShield') ELSE '[]'::jsonb END;
      ELSE
        list := d #> paths[k]::text[];
        CONTINUE WHEN jsonb_typeof(list) IS DISTINCT FROM 'array';
      END IF;
      touched := false;
      FOR idx IN 0 .. jsonb_array_length(list) - 1 LOOP
        v := list -> idx;
        CONTINUE WHEN jsonb_typeof(v) IS DISTINCT FROM 'object' OR v -> 'owned' IS DISTINCT FROM 'true'::jsonb
          OR v -> 'starting' = 'true'::jsonb OR jsonb_typeof(v -> 'stashId') = 'number'
          OR jsonb_typeof(v -> 'name') IS DISTINCT FROM 'string' OR btrim(v ->> 'name') = '';
        nm := kinds[k] || chr(31) || btrim(v ->> 'name');
        r := coalesce((rem ->> nm)::bigint, 0);
        IF r > 0 THEN
          rem := jsonb_set(rem, ARRAY[nm], to_jsonb(r - 1));
        ELSE
          list := jsonb_set(list, ARRAY[idx::text], v - 'owned');
          unowned := unowned + 1;
          touched := true;
          changed := true;
        END IF;
      END LOOP;
      IF touched THEN
        IF k = 4 THEN
          d := d || jsonb_build_object('equippedShield', list -> 0);
        ELSE
          d := jsonb_set(d, paths[k]::text[], list);
        END IF;
      END IF;
    END LOOP;

    inv := CASE WHEN jsonb_typeof(d -> 'inventory') = 'array' THEN d -> 'inventory' ELSE '[]'::jsonb END;
    SELECT coalesce(array_agg(e.v ->> 'id'), ARRAY[]::text[]) INTO ids
      FROM jsonb_array_elements(inv) AS e(v) WHERE jsonb_typeof(e.v -> 'id') = 'string';
    out_inv := '[]'::jsonb;
    FOR idx IN 0 .. jsonb_array_length(inv) - 1 LOOP
      v := inv -> idx;
      IF jsonb_typeof(v) = 'object' AND jsonb_typeof(v -> 'ref') = 'object'
         AND v #>> '{ref,kind}' IN ('weapon', 'armor', 'shield')
         AND jsonb_typeof(v #> '{ref,name}') = 'string' AND btrim(v #>> '{ref,name}') <> ''
         AND v -> 'free' IS DISTINCT FROM 'true'::jsonb AND v -> 'starting' IS DISTINCT FROM 'true'::jsonb THEN
        q := CASE
          WHEN jsonb_typeof(v -> 'quantity') = 'number' AND (v ->> 'quantity')::numeric = trunc((v ->> 'quantity')::numeric)
               AND (v ->> 'quantity')::numeric BETWEEN 1 AND 9999 THEN (v ->> 'quantity')::numeric::bigint
          WHEN jsonb_typeof(v -> 'quantity') = 'string' AND btrim(v ->> 'quantity') ~ '^[0-9]{1,4}$'
               AND btrim(v ->> 'quantity')::integer >= 1 THEN btrim(v ->> 'quantity')::bigint
          ELSE 1
        END;
        nm := (v #>> '{ref,kind}') || chr(31) || btrim(v #>> '{ref,name}');
        r := coalesce((rem ->> nm)::bigint, 0);
        kept := least(q, r);
        rem := jsonb_set(rem, ARRAY[nm], to_jsonb(r - kept));
        IF kept = q THEN
          out_inv := out_inv || jsonb_build_array(v);
        ELSIF kept = 0 THEN
          out_inv := out_inv || jsonb_build_array(v || '{"free": true}'::jsonb);
          freed := freed + q;
          changed := true;
        ELSE
          LOOP
            nid := substr(replace(gen_random_uuid()::text, '-', ''), 1, 12);
            EXIT WHEN NOT (nid = ANY (ids));
          END LOOP;
          ids := ids || nid;
          out_inv := out_inv
            || jsonb_build_array(v || jsonb_build_object('quantity', kept))
            || jsonb_build_array((v - 'id') || jsonb_build_object('quantity', q - kept, 'free', true, 'id', nid));
          freed := freed + (q - kept);
          split := split + 1;
          changed := true;
        END IF;
      ELSE
        out_inv := out_inv || jsonb_build_array(v);
      END IF;
    END LOOP;
    IF jsonb_typeof(d -> 'inventory') = 'array' THEN
      d := d || jsonb_build_object('inventory', out_inv);
    END IF;

    CONTINUE WHEN NOT changed;
    IF octet_length(d::text) > 4194304 THEN
      too_big := too_big + 1;
    ELSE
      UPDATE "characters" SET "data" = d WHERE "id" = c."id";
      chars := chars + 1;
    END IF;
  END LOOP;

  RAISE NOTICE 'data: legacy gear: % owned units backed by a purchase stay owned', backed;
  RAISE NOTICE 'data: legacy gear: % pack units marked free (% rows split) and % worn pieces no longer owned, in % characters', freed, split, unowned, chars;
  IF too_big > 0 THEN
    RAISE NOTICE 'data: legacy gear: % characters left as they are, their data would go over the size cap', too_big;
  END IF;
  IF full_logs > 0 THEN
    RAISE NOTICE 'data: legacy gear: % campaigns have 500 or more shop log lines; purchases trimmed from the log back nothing', full_logs;
  END IF;
END
$legacy_gear_provenance$;

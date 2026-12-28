DO $starting_gear_owned$
DECLARE
  systems integer;
  sys text;
  classes jsonb;
  races jsonb;
  c record;
  se jsonb;
  shifted boolean;
  w jsonb;
  a jsonb;
  s jsonb;
  nm text;
  slot text;
  idx integer;
  marked integer;
  next_data jsonb;
  total integer := 0;
  chars integer := 0;
  too_big integer := 0;
BEGIN
  SELECT count(DISTINCT "system"), min("system") INTO systems, sys FROM "system_data" WHERE "kind" = 'classes';
  IF systems <> 1 THEN
    RAISE NOTICE 'data: starting gear owned: % systems with a classes row, nothing marked', systems;
    RETURN;
  END IF;
  SELECT "data" -> 'data' INTO classes FROM "system_data" WHERE "system" = sys AND "kind" = 'classes';
  SELECT "data" -> 'data' INTO races FROM "system_data" WHERE "system" = sys AND "kind" = 'races';
  IF jsonb_typeof(classes) IS DISTINCT FROM 'object' THEN
    RAISE NOTICE 'data: starting gear owned: the classes row of % lists no classes, nothing marked', sys;
    RETURN;
  END IF;

  FOR c IN
    SELECT ch.id, ch.data
    FROM characters ch
    WHERE jsonb_typeof(ch.data -> 'class') = 'string'
      AND EXISTS (
        SELECT 1
        FROM jsonb_array_elements(
          CASE WHEN jsonb_typeof(ch.data -> 'equippedWeapons') = 'array' THEN ch.data -> 'equippedWeapons' ELSE '[]'::jsonb END
          || CASE WHEN jsonb_typeof(ch.data -> 'equippedArmor') = 'array' THEN ch.data -> 'equippedArmor' ELSE '[]'::jsonb END
          || CASE WHEN jsonb_typeof(ch.data #> '{transformState,originalData,equippedWeapons}') = 'array' THEN ch.data #> '{transformState,originalData,equippedWeapons}' ELSE '[]'::jsonb END
          || CASE WHEN jsonb_typeof(ch.data -> 'equippedShield') = 'object' THEN jsonb_build_array(ch.data -> 'equippedShield') ELSE '[]'::jsonb END
        ) AS e(v)
        WHERE jsonb_typeof(e.v) = 'object'
          AND jsonb_typeof(e.v -> 'stashId') IS DISTINCT FROM 'number'
          AND e.v -> 'owned' IS DISTINCT FROM 'true'::jsonb
      )
    ORDER BY ch.id
    FOR UPDATE
  LOOP
    se := classes -> (c.data ->> 'class') -> 'startingEquipment';
    CONTINUE WHEN jsonb_typeof(se) IS DISTINCT FROM 'object';
    marked := 0;
    shifted := jsonb_typeof(c.data #> '{transformState,active}') = 'string';
    w := CASE WHEN shifted THEN c.data #> '{transformState,originalData,equippedWeapons}' ELSE c.data -> 'equippedWeapons' END;
    w := CASE WHEN jsonb_typeof(w) = 'array' THEN w ELSE '[]'::jsonb END;
    a := CASE WHEN jsonb_typeof(c.data -> 'equippedArmor') = 'array' THEN c.data -> 'equippedArmor' ELSE '[]'::jsonb END;
    s := c.data -> 'equippedShield';

    FOR nm IN
      SELECT x.n FROM (VALUES
        (1, CASE WHEN jsonb_typeof(se -> 'weapon') = 'string' THEN se ->> 'weapon' END),
        (2, CASE WHEN jsonb_typeof(races -> (c.data ->> 'race') #> '{startingEquipment,weapon}') = 'string'
                 THEN races -> (c.data ->> 'race') #>> '{startingEquipment,weapon}' END)
      ) AS x(o, n)
      WHERE x.n IS NOT NULL AND x.n <> ''
      ORDER BY x.o
    LOOP
      CONTINUE WHEN EXISTS (
        SELECT 1 FROM jsonb_array_elements(w) AS e(v)
        WHERE jsonb_typeof(e.v) = 'object' AND e.v ->> 'name' = nm
          AND jsonb_typeof(e.v -> 'stashId') IS DISTINCT FROM 'number' AND e.v -> 'owned' = 'true'::jsonb
      );
      idx := NULL;
      SELECT e.o - 1 INTO idx FROM jsonb_array_elements(w) WITH ORDINALITY AS e(v, o)
        WHERE jsonb_typeof(e.v) = 'object' AND e.v ->> 'name' = nm
          AND jsonb_typeof(e.v -> 'stashId') IS DISTINCT FROM 'number' AND e.v -> 'owned' IS DISTINCT FROM 'true'::jsonb
        ORDER BY e.o LIMIT 1;
      IF idx IS NOT NULL THEN
        w := jsonb_set(w, ARRAY[idx::text], (w -> idx) || '{"owned": true, "starting": true}'::jsonb);
        marked := marked + 1;
      END IF;
    END LOOP;

    IF jsonb_typeof(se -> 'armor') = 'object' THEN
      FOR slot, nm IN
        SELECT x.key, x.value FROM jsonb_each_text(se -> 'armor') AS x(key, value)
        WHERE jsonb_typeof((se -> 'armor') -> x.key) = 'string'
      LOOP
        CONTINUE WHEN EXISTS (
          SELECT 1 FROM jsonb_array_elements(a) AS e(v)
          WHERE jsonb_typeof(e.v) = 'object' AND e.v ->> 'name' = nm AND e.v ->> 'bodypart' = slot
            AND jsonb_typeof(e.v -> 'stashId') IS DISTINCT FROM 'number' AND e.v -> 'owned' = 'true'::jsonb
        );
        idx := NULL;
        SELECT e.o - 1 INTO idx FROM jsonb_array_elements(a) WITH ORDINALITY AS e(v, o)
          WHERE jsonb_typeof(e.v) = 'object' AND e.v ->> 'name' = nm AND e.v ->> 'bodypart' = slot
            AND jsonb_typeof(e.v -> 'stashId') IS DISTINCT FROM 'number' AND e.v -> 'owned' IS DISTINCT FROM 'true'::jsonb
          ORDER BY e.o LIMIT 1;
        IF idx IS NOT NULL THEN
          a := jsonb_set(a, ARRAY[idx::text], (a -> idx) || '{"owned": true, "starting": true}'::jsonb);
          marked := marked + 1;
        END IF;
      END LOOP;
    END IF;

    IF jsonb_typeof(se -> 'shield') = 'string' AND jsonb_typeof(s) = 'object' AND s ->> 'name' = se ->> 'shield'
       AND jsonb_typeof(s -> 'stashId') IS DISTINCT FROM 'number' AND s -> 'owned' IS DISTINCT FROM 'true'::jsonb THEN
      s := s || '{"owned": true, "starting": true}'::jsonb;
      marked := marked + 1;
    END IF;

    IF marked > 0 THEN
      next_data := c.data || jsonb_build_object('equippedArmor', a);
      IF jsonb_typeof(s) = 'object' THEN
        next_data := next_data || jsonb_build_object('equippedShield', s);
      END IF;
      IF shifted THEN
        next_data := jsonb_set(next_data, '{transformState,originalData,equippedWeapons}', w);
      ELSE
        next_data := next_data || jsonb_build_object('equippedWeapons', w);
      END IF;
      IF octet_length(next_data::text) > 4194304 THEN
        too_big := too_big + 1;
      ELSE
        UPDATE characters SET data = next_data WHERE id = c.id;
        chars := chars + 1;
        total := total + marked;
      END IF;
    END IF;
  END LOOP;
  RAISE NOTICE 'data: starting gear owned: % pieces in % characters marked as their own', total, chars;
  IF too_big > 0 THEN
    RAISE NOTICE 'data: starting gear owned: % characters left unmarked, their data would go over the size cap', too_big;
  END IF;
END
$starting_gear_owned$;

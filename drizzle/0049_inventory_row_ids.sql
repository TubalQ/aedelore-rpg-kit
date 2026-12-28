DO $inventory_row_ids$
DECLARE
  c record;
  el jsonb;
  pack jsonb;
  next_data jsonb;
  taken text[];
  seen text[];
  rid text;
  given integer;
  total integer := 0;
  chars integer := 0;
  too_big integer := 0;
BEGIN
  FOR c IN
    SELECT ch.id, ch.data
    FROM characters ch
    WHERE jsonb_typeof(ch.data -> 'inventory') = 'array'
      AND (
        SELECT count(*) FILTER (WHERE r.rid IS NULL) > 0 OR count(r.rid) <> count(DISTINCT r.rid)
        FROM (
          SELECT CASE WHEN jsonb_typeof(x.v -> 'id') = 'string' AND (x.v ->> 'id') ~ '^[0-9a-f]{12}$' THEN x.v ->> 'id' END AS rid
          FROM jsonb_array_elements(ch.data -> 'inventory') AS x(v)
          WHERE jsonb_typeof(x.v) = 'object'
        ) r
      )
    ORDER BY ch.id
    FOR UPDATE
  LOOP
    taken := ARRAY(
      SELECT x.v ->> 'id'
      FROM jsonb_array_elements(c.data -> 'inventory') AS x(v)
      WHERE jsonb_typeof(x.v) = 'object' AND jsonb_typeof(x.v -> 'id') = 'string' AND (x.v ->> 'id') ~ '^[0-9a-f]{12}$'
    );
    seen := ARRAY[]::text[];
    pack := '[]'::jsonb;
    given := 0;
    FOR el IN
      SELECT x.v FROM jsonb_array_elements(c.data -> 'inventory') WITH ORDINALITY AS x(v, ord) ORDER BY x.ord
    LOOP
      IF jsonb_typeof(el) = 'object' THEN
        rid := CASE WHEN jsonb_typeof(el -> 'id') = 'string' AND (el ->> 'id') ~ '^[0-9a-f]{12}$' THEN el ->> 'id' END;
        IF rid IS NULL OR rid = ANY (seen) THEN
          LOOP
            rid := left(replace(gen_random_uuid()::text, '-', ''), 12);
            EXIT WHEN NOT (rid = ANY (taken));
          END LOOP;
          taken := taken || rid;
          el := el || jsonb_build_object('id', rid);
          given := given + 1;
        END IF;
        seen := seen || rid;
      END IF;
      pack := pack || jsonb_build_array(el);
    END LOOP;
    IF given > 0 THEN
      next_data := c.data || jsonb_build_object('inventory', pack);
      IF octet_length(next_data::text) > 4194304 THEN
        too_big := too_big + 1;
      ELSE
        UPDATE characters SET data = next_data WHERE id = c.id;
        chars := chars + 1;
        total := total + given;
      END IF;
    END IF;
  END LOOP;
  RAISE NOTICE 'data: inventory row ids: % rows in % characters given an id', total, chars;
  IF too_big > 0 THEN
    RAISE NOTICE 'data: inventory row ids: % characters left without, their data would go over the size cap', too_big;
  END IF;
END
$inventory_row_ids$;

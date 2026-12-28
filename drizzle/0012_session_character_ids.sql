DO $session_refs$
DECLARE
  s record;
  k text;
  f record;
  el jsonb;
  list jsonb;
  names jsonb;
  refs jsonb;
  nm text;
  ids integer[];
  nd jsonb;
  changed boolean;
  linked integer := 0;
  ambiguous integer := 0;
  unknown integer := 0;
BEGIN
  FOR s IN SELECT g.id, g.campaign_id, g.data AS d FROM game_sessions g WHERE jsonb_typeof(g.data) = 'object' FOR UPDATE LOOP
    nd := s.d;
    changed := false;
    FOREACH k IN ARRAY ARRAY['npcs', 'places', 'encounters', 'items', 'equipment', 'readAloud', 'eventLog', 'turningPoints'] LOOP
      CONTINUE WHEN jsonb_typeof(nd -> k) IS DISTINCT FROM 'array';
      list := '[]'::jsonb;
      FOR el IN SELECT x.value FROM jsonb_array_elements(nd -> k) AS x LOOP
        IF jsonb_typeof(el) = 'object' THEN
          FOR f IN SELECT * FROM (VALUES ('visibleTo', 'visibleToRefs'), ('givenTo', 'givenToRefs')) AS t(names_key, refs_key) LOOP
            CONTINUE WHEN f.names_key = 'givenTo' AND k NOT IN ('items', 'equipment');
            CONTINUE WHEN el ? f.refs_key;
            names := CASE jsonb_typeof(el -> f.names_key)
              WHEN 'array' THEN el -> f.names_key
              WHEN 'string' THEN jsonb_build_array(el -> f.names_key)
              ELSE '[]'::jsonb
            END;
            refs := '[]'::jsonb;
            FOR nm IN
              SELECT DISTINCT CASE WHEN f.names_key = 'givenTo' THEN btrim(n #>> '{}') ELSE n #>> '{}' END
              FROM jsonb_array_elements(names) AS n
              WHERE jsonb_typeof(n) = 'string'
            LOOP
              CONTINUE WHEN nm = '' OR lower(btrim(nm)) IN ('all', 'dm');
              SELECT array_agg(c.id ORDER BY c.id) INTO ids
              FROM characters c
              WHERE c.campaign_id = s.campaign_id AND c.name = nm;
              IF ids IS NULL THEN
                unknown := unknown + 1;
              ELSIF array_length(ids, 1) > 1 THEN
                ambiguous := ambiguous + 1;
              ELSE
                refs := refs || jsonb_build_array(jsonb_build_object('id', ids[1], 'name', nm));
                linked := linked + 1;
              END IF;
            END LOOP;
            IF jsonb_array_length(refs) > 0 THEN
              el := el || jsonb_build_object(f.refs_key, refs);
              changed := true;
            END IF;
          END LOOP;
        END IF;
        list := list || jsonb_build_array(el);
      END LOOP;
      nd := jsonb_set(nd, ARRAY[k], list);
    END LOOP;
    IF changed THEN
      UPDATE game_sessions g SET data = nd WHERE g.id = s.id;
    END IF;
  END LOOP;
  EXECUTE format(
    'COMMENT ON COLUMN game_sessions.data IS %L',
    format(
      'session data (%s): visibleTo and givenTo names linked to character ids: %s; left as names: %s ambiguous, %s unknown.',
      to_char(now(), 'YYYY-MM-DD'), linked, ambiguous, unknown
    )
  );
END
$session_refs$;

-- Optional for existing databases only. Review a representative period of
-- index statistics before running. Never assume a recent reset means zero use.
-- No automatic deployment. Abort on contention or any recorded index scans.
BEGIN;
SET LOCAL lock_timeout = '1s';
DO $$
DECLARE
  candidate record;
BEGIN
  IF NOT current_setting('track_counts')::boolean THEN
    RAISE EXCEPTION 'Index usage statistics are disabled';
  END IF;
  FOR candidate IN
    SELECT indexrelname, idx_scan
    FROM pg_stat_user_indexes
    WHERE schemaname = 'public' AND relname = 'newsletter_delivery_batch_recipients'
      AND indexrelname IN ('idx_delivery_recipients_kit_merge_fingerprint',
                           'idx_delivery_recipients_kit_merge_status')
  LOOP
    IF candidate.idx_scan IS DISTINCT FROM 0 THEN
      RAISE EXCEPTION 'Review usage before removing % (% scans)', candidate.indexrelname, candidate.idx_scan;
    END IF;
    EXECUTE format('DROP INDEX public.%I', candidate.indexrelname);
  END LOOP;
END $$;
COMMIT;

-- One hold makes one booking. Two presses of "Continue" at the same moment could each make a
-- booking for the same hold (bug 1 Jan 2027, fixed with the unique index engagements_one_per_hold).
-- The index is only made where no hold already has two, so this also shows any database left without it.
SELECT count(*)
FROM (
  SELECT scheduling_hold_id
  FROM engagements
  WHERE scheduling_hold_id IS NOT NULL
  GROUP BY scheduling_hold_id
  HAVING count(*) > 1
) doubles;

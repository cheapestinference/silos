import unittest

from depot.dates import add_days, check_date, compare_dates, days_between, is_iso_date
from depot.errors import DepotError


class DatesTest(unittest.TestCase):
    def test_iso_dates_are_real_calendar_days(self):
        self.assertTrue(is_iso_date("2026-02-28"))
        self.assertTrue(is_iso_date("2028-02-29"))
        self.assertFalse(is_iso_date("2026-02-29"))
        self.assertFalse(is_iso_date("2026-2-3"))
        self.assertFalse(is_iso_date("20260203"))
        self.assertFalse(is_iso_date(None))

    def test_check_date_refuses_with_invalid_date(self):
        self.assertEqual(check_date("2026-03-01"), "2026-03-01")
        with self.assertRaises(DepotError) as cm:
            check_date("2026-13-01", "today")
        self.assertEqual(cm.exception.code, "INVALID_DATE")
        self.assertIn("today", cm.exception.message)

    def test_add_days_crosses_months_and_years(self):
        self.assertEqual(add_days("2026-01-31", 1), "2026-02-01")
        self.assertEqual(add_days("2026-12-31", 1), "2027-01-01")
        self.assertEqual(add_days("2026-03-01", -1), "2026-02-28")
        self.assertEqual(add_days("2026-03-01", 0), "2026-03-01")

    def test_days_between_and_compare(self):
        self.assertEqual(days_between("2026-03-01", "2026-03-15"), 14)
        self.assertEqual(days_between("2026-03-15", "2026-03-01"), -14)
        self.assertLess(compare_dates("2026-03-01", "2026-03-02"), 0)
        self.assertEqual(compare_dates("2026-03-02", "2026-03-02"), 0)
        self.assertGreater(compare_dates("2027-01-01", "2026-12-31"), 0)


if __name__ == "__main__":
    unittest.main()

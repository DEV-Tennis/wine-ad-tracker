# Browser tests (no login needed: Supabase is stubbed)
pip install playwright axe-playwright-python
cd tests
python3 scroll_test.py   # grid/table scroll behaviour
python3 a11y_test.py     # axe-core WCAG 2.x AA scan, light + dark
(Edit the Chrome path inside if yours differs.)

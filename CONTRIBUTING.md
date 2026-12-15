# Contributing to QA Agent

Use Node.js 24+, Python 3.12 and a clean virtual environment. Run the following checks from the checkout.

```sh
npm ci --ignore-scripts
python -m pip install -r requirements-dev.txt
python scripts/validate_skills.py
python scripts/build_index.py --check
python scripts/run_evals.py --static --all --min-pass-rate 100
python -m unittest discover -s tests -p "test_*.py"
npm run test:core
npm test
npx --no-install playwright install chromium
npm run test:browser
npm run test:qa
```

Set `PYTHONUTF8=1` in Windows environments. Some process-group and Bash
tests run on POSIX only. CI tests the core on Windows and Linux. The optional
[application lab](tests/workflows/mailpit/README.md) uses local fixtures and
a separately pinned Mailpit binary. Start it with a manual workflow dispatch.

For a skill change, follow the [template](docs/SKILL_TEMPLATE.md). Add evaluation
cases for both good and misleading answers. Regenerate the index with
`python scripts/build_index.py`. Keep the [catalog](docs/CATALOG.md) and routing
tests in sync. Use synthetic data, preserve license notices and keep host paths,
credentials and generated reports out of commits.

For runner changes, include a successful control, a known failure and a case
where evidence is missing. For model integration changes use loopback fixtures.
Run paid or external evaluations only with an approved endpoint and budget.

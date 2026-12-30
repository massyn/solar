# solar

- `data/` is committed on purpose: the scheduled workflow writes to it on `main`, and it
  is the record the web pages will be built from. Do not ignore it.
- The system serial number must not appear in committed files or logs.
- The website in `web/` follows the massyn/style guide and has no build step.
- Run `node --test tests/web/*.mjs`, `pytest`, `ruff check .` and `black --check .` before committing.

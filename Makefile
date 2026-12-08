PYTHON := .venv/bin/python
PYTEST := .venv/bin/pytest
RELATE := $(shell command -v relate 2>/dev/null || echo "$(HOME)/.local/bin/relate")

.PHONY: help build-store benchmark test verify web-dev

help:
	@echo "Targets: verify | test | benchmark | build-store | web-dev"

build-store:
	$(PYTHON) scripts/build_store.py

benchmark:
	$(PYTHON) scripts/benchmark.py

test:
	$(PYTEST) -v
	cd web && npm test

verify:
	$(PYTEST) -v
	$(PYTHON) scripts/benchmark.py
	$(RELATE) -d ./vault --read-only --json "MATCH (n) RETURN count(n) AS total_nodes"
	$(RELATE) --json -d ./data/opsvault.rl "MATCH (r:Runbook) RETURN r.drift_status AS status, count(*) AS cnt ORDER BY cnt DESC"
	cd web && npm test && npm run build

web-dev:
	cd web && npm run dev

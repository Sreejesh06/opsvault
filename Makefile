PYTHON ?= .venv/bin/python
PYTEST ?= .venv/bin/pytest
RELATE := $(shell command -v relate 2>/dev/null || echo "$(HOME)/.local/bin/relate")

.PHONY: help setup build-store benchmark test verify web-dev

help:
	@echo "Targets: setup | verify | test | benchmark | build-store | web-dev"

setup:
	@if [ ! -x "$(PYTEST)" ]; then \
		if command -v uv >/dev/null 2>&1; then \
			uv venv .venv && uv pip install --python .venv/bin/python -e ".[dev]"; \
		else \
			python3 -m venv .venv && .venv/bin/pip install --upgrade pip && .venv/bin/pip install -e ".[dev]"; \
		fi; \
	fi
	@if [ ! -d "web/node_modules" ]; then \
		cd web && npm install; \
	fi

build-store:
	$(PYTHON) scripts/build_store.py

benchmark:
	$(PYTHON) scripts/benchmark.py

test:
	$(PYTEST) -v
	cd web && npm test

verify:
	@PY_BIN="$(PYTHON)"; \
	PT_BIN="$(PYTEST)"; \
	if [ ! -x "$$PT_BIN" ]; then \
		if command -v pytest >/dev/null 2>&1 && python3 -c "import opsvault, relate" >/dev/null 2>&1; then \
			PY_BIN="python3"; \
			PT_BIN="pytest"; \
		else \
			$(MAKE) setup; \
		fi; \
	fi; \
	if [ ! -d "web/node_modules" ]; then \
		cd web && npm install; \
	fi; \
	"$$PT_BIN" -v && \
	"$$PY_BIN" scripts/benchmark.py && \
	if [ -x "$(RELATE)" ] || command -v relate >/dev/null 2>&1; then \
		RELATE_BIN=$$(command -v relate 2>/dev/null || echo "$(RELATE)"); \
		"$$RELATE_BIN" -d ./vault --read-only --json "MATCH (n) RETURN count(n) AS total_nodes"; \
		"$$RELATE_BIN" --json -d ./data/opsvault.rl "MATCH (r:Runbook) RETURN r.drift_status AS status, count(*) AS cnt ORDER BY cnt DESC"; \
		if [ -d "extensions/opsvault" ]; then "$$RELATE_BIN" extension check ./extensions/opsvault; fi; \
	else \
		echo "NOTE: 'relate' CLI binary not found on PATH or $(HOME)/.local/bin/relate; skipping native CLI store checks."; \
	fi && \
	cd web && npm test && npm run build

web-dev:
	cd web && npm run dev

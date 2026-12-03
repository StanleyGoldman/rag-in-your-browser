# The Lab's workflow. `make` alone lists the targets. Each one installs the
# npm dependencies first when package-lock.json is newer than node_modules.

.DEFAULT_GOAL := help
.PHONY: help build serve check clean

help: ## List the targets
	@grep -E '^[a-z]+:.*## ' $(MAKEFILE_LIST) | awk -F':.*## ' '{ printf "  make %-7s %s\n", $$1, $$2 }'

node_modules: package.json package-lock.json
	npm ci
	@touch node_modules

build: node_modules ## Build the Lab into dist/
	node build.mjs

serve: node_modules ## Serve the Lab on http://localhost:8000/, rebuilding on every change
	node build.mjs --serve

check: node_modules ## Type-check, run the tests, then build
	npx tsc -p .
	npx vitest run
	node build.mjs

clean: ## Remove dist/ and node_modules/
	rm -rf dist node_modules

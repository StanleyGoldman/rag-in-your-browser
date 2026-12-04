# The Lab's workflow. `make` alone lists the targets. Each one that runs node
# (build, serve, check, release) installs the npm dependencies first when
# package.json or package-lock.json is newer than node_modules.

.DEFAULT_GOAL := help
.PHONY: help build serve check clean release prototype

help: ## List the targets
	@grep -E '^[a-z]+:.*## ' $(MAKEFILE_LIST) | awk -F':.*## ' '{ printf "  make %-7s %s\n", $$1, $$2 }'

node_modules: package.json package-lock.json
	npm ci
	@touch node_modules

build: node_modules ## Build the Lab into dist/
	node build.mjs

serve: node_modules ## Serve the Lab on http://localhost:8000/, rebuilding when src/ changes
	node build.mjs --serve

check: node_modules ## Type-check, run the tests, build, then check the output
	npx tsc -p .
	npx vitest run
	node build.mjs
	node tools/check-dist.mjs dist

clean: ## Remove dist/
	rm -rf dist

release: node_modules ## Tag vx.y.z, push it and publish a GitHub Release: make release VERSION=x.y.z
	node release.mjs "$(VERSION)"

prototype: node_modules ## PROTOTYPE, throw away: About card variants on http://localhost:8030/about.html
	node prototype/about-repo-link/serve.mjs

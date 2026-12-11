.PHONY: help test bin server smoke package upload publish build doc shell clean

help:
	@echo "Targets:"
	@echo "  make test      run the PostgreSQL integration suite (pixi run test)"
	@echo "  make bin       build nova_flow_bin (links libpython)"
	@echo "  make server    build and run the backend on :8092"
	@echo "  make smoke     HTTP smoke test against a freshly built backend"
	@echo "  make package   precompile src/nova_flow"
	@echo "  make build     build the conda package with rattler-build"
	@echo "  make publish   upload to prefix.dev mojo-force (PREFIX_API_KEY)"
	@echo "  make doc       serve the docs site (mkdocs)"
	@echo "  make shell     open the pixi environment shell"
	@echo "  make clean     remove build artifacts"

test:
	pixi run test

bin:
	pixi run bin

server:
	pixi run server

smoke:
	pixi run smoke

package:
	pixi run mojo precompile src/nova_flow -o nova_flow.mojoc

upload: publish

publish:
	pixi run publish

build:
	pixi run build

doc:
	mkdocs serve

shell:
	pixi shell

clean:
	rm -rf output/ *.mojoc nova_flow_bin __pycache__

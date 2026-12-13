.PHONY: test bench lint-hygiene verify start

start:
	node src/index.mjs

test:
	node --test test/*.test.mjs

bench:
	node scripts/bench.mjs

lint-hygiene:
	node scripts/lint-hygiene.mjs

verify: lint-hygiene test bench

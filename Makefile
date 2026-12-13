.PHONY: test bench lint-hygiene submit-check verify start

start:
	node src/index.mjs

test:
	node --test test/*.test.mjs

bench:
	node scripts/bench.mjs

lint-hygiene:
	node scripts/lint-hygiene.mjs

submit-check:
	node scripts/submit-check.mjs

verify: lint-hygiene test bench

check-projects *args:
	@printf "\033[0;32m>>> Check the generated projects, with Pulumi's mocks\033[0m\n"
	node scripts/check-projects.mjs {{args}}

install:
	@printf "\033[0;32m>>> Installing dependencies\033[0m\n"
	npm install

lint:
	@printf "\033[0;32m>>> Lint code\033[0m\n"
	npm run lint

lint-fix:
	@printf "\033[0;32m>>> Lint code\033[0m\n"
	npm run lint:fix

outdated:
	@printf "\033[0;32m>>> Check for outdated dependencies\033[0m\n"
	-npm outdated

publish:
	@printf "\033[0;32m>>> Publish packages\033[0m\n"
	npx shipjs trigger

promote version:
	@printf "\033[0;32m>>> Promoting {{version}} to latest\033[0m\n"
	npm dist-tag add generator-dzangolab-azure@{{version}} latest

release:
	@printf "\033[0;32m>>> Prepare packages for release\033[0m\n"
	npx shipjs prepare

sort-package:
	@printf "\033[0;32m>>> Format package.json\033[0m\n"
	npm run sort-package

test:
	@printf "\033[0;32m>>> Run tests\033[0m\n"
	npm test

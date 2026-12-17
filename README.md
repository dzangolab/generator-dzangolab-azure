# generator-dzangolab-azure

A Yeoman generator (collection of generators) that scaffolds Pulumi TypeScript projects, and an Ansible folder, to provision Azure resources and Docker Swarm clusters.

Built the same way as [generator-dzangolab-iac](https://github.com/dzangolab/generator-dzangolab-iac). What each generator asks and generates is described in the user manual, [docs-dzangolab-iac-generator](https://github.com/dzangolab/docs-dzangolab-iac-generator).

The product and engineering documents (features, specs, design, testing plan, implementation plan) live in [productkb-generator-dzangolab-azure](https://github.com/dzangolab/productkb-generator-dzangolab-azure).

## Usage

You need an Azure account, Node.js, [Pulumi](https://www.pulumi.com/docs/iac/download-install/), [Ansible](https://docs.ansible.com/ansible/latest/installation_guide/), [direnv](https://direnv.net/) and [Yeoman](https://yeoman.io/) (`npm i -g yo`).

1. Install the generator. It is not on npm yet, so link it from a clone:

    ```bash
    git clone https://github.com/dzangolab/generator-dzangolab-azure.git
    cd generator-dzangolab-azure
    npm install
    npm link
    ```

2. In the parent folder of the project, run a generator, from the list or by name:

    ```bash
    yo dzangolab-azure
    yo dzangolab-azure:vnet
    ```

3. Follow the readme of the generated project. See the [manual](https://github.com/dzangolab/docs-dzangolab-iac-generator/blob/main/docs/Azure/index.md) for each generator's prompts and settings.

## Development

```bash
npm install     # or: just install
npm run lint    # biome lint .
npm test        # jest
```

### Checking the generated projects

`npm test` checks what the generators write. To check that the projects they write work, without Azure:

```bash
npm run check:projects                    # or: just check-projects
npm run check:projects -- --dir ../check  # keeps the folder, and its packages for the next run
```

It generates every Pulumi project (a whole swarm, then entra and the Pulumi backend), installs their packages once, and for each project:

1. type-checks it with `tsc`, against the real Pulumi packages;
2. runs it with [Pulumi's mocks](https://www.pulumi.com/docs/iac/guides/testing/unit/), which record each resource instead of creating it, and compares the resources and stack outputs with those of its page in the manual.

The expected resources and outputs are in `EXPECTED`, in `scripts/check-projects.mjs`: change them with the manual. The check needs network access for `npm install`, but no Azure account. It can't check what only Azure can: names it refuses, quotas, permissions, or cloud-init on the virtual machines.

Commit messages follow [conventional commits](https://www.conventionalcommits.org), checked by commitlint. Releases go through [Ship.js](https://github.com/algolia/shipjs): `just release`.

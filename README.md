# generator-dzangolab-azure

A Yeoman generator (collection of generators) that scaffolds Pulumi TypeScript projects, and an Ansible folder, to provision Azure resources and Docker Swarm clusters.

Built the same way as [generator-dzangolab-iac](https://github.com/dzangolab/generator-dzangolab-iac). What each generator asks and generates is described in the user manual, [docs-dzangolab-iac-generator](https://github.com/dzangolab/docs-dzangolab-iac-generator).

The product and engineering documents (features, specs, design, testing plan, implementation plan) live in [productkb-generator-dzangolab-azure](https://github.com/dzangolab/productkb-generator-dzangolab-azure).

## Development

```bash
npm install     # or: just install
npm run lint    # biome lint .
npm test        # jest
```

Commit messages follow [conventional commits](https://www.conventionalcommits.org), checked by commitlint. Releases go through [Ship.js](https://github.com/algolia/shipjs): `just release`.

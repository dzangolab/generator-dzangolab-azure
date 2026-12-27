import { fileURLToPath } from "node:url";

import Generator from "yeoman-generator";

import optionOrPrompt from "./optionOrPrompt.js";

const ENV_EXAMPLE = fileURLToPath(new URL("./templates/.env.example", import.meta.url));

// The names of the backend's resources, from its name, as the backend's config.ts makes their defaults.
// Storage account and key vault names are global to Azure, and limited to 24 characters.
export const toBackend = (backendName) => ({
  containerName: backendName,
  keyName: `${backendName}-backend-key`,
  storageAccountName: backendName.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 24),
  vaultName: backendName.slice(0, 24),
});

class PulumiGenerator extends Generator {
  constructor(args, opts) {
    super(args, opts);

    this._optionOrPrompt = optionOrPrompt;

    this.options.versions = {
      nunjucks: "^3",
      pulumi: "^3",
      pulumi_azure_native: "^3",
      pulumi_azuread: "^6",
      pulumi_command: "^1",
      pulumi_random: "^4",
      types_node: "^25",
      types_nunjucks: "^3",
      typescript: "^5",
    };

    this.option("folderName", {
      type: String,
      required: false,
      default: undefined,
      desc: "Folder the project is generated in, inside the current folder"
    });

    this.option("projectName", {
      type: String,
      required: false,
      default: undefined,
      desc: "Pulumi project name"
    });

    this.option("stackName", {
      type: String,
      required: false,
      default: undefined,
      desc: "Pulumi stack to create the config for"
    });

    // Not prompted: .env is optional. A backend is usually named after the stack.
    this.option("backendName", {
      type: String,
      required: false,
      default: undefined,
      desc: "Name of the Pulumi backend, for .env.example: by default, the name of the stack"
    });
  }

  async _writeEnvExample() {
    await this.fs.copyTplAsync(
      ENV_EXAMPLE,
      this.destinationPath(this.props.folderName, ".env.example"),
      toBackend(this.options.backendName || this.props.stackName),
    );
  }

  // The template has no leading dot: npm leaves every .gitignore out of the package.
  async _writeGitignore() {
    await this.fs.copyAsync(
      this.templatePath(this.name, "gitignore"),
      this.destinationPath(this.props.folderName, ".gitignore"),
    );
  }

  async _writeProject() {
    const templateData = { ...this.options, ...this.props };

    // First, so that a project's own .env.example, such as the backend's, replaces it.
    await this._writeEnvExample();

    await this.fs.copyTplAsync(
      this.templatePath(this.name),
      this.destinationPath(this.props.folderName),
      templateData,
      {},
      {
        globOptions: {
          dot: true,
          ignore: ["**/Pulumi.stack.yaml", "**/gitignore"],
        },
      },
    );

    await this._writeGitignore();

    await this.fs.copyTplAsync(
      this.templatePath(this.name, "Pulumi.stack.yaml"),
      this.destinationPath(this.props.folderName, `Pulumi.${this.props.stackName}.yaml`),
      templateData,
    );
  }
}

export default PulumiGenerator;

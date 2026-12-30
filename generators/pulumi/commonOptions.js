// The questions every generator needs answered, as specified in "Common options for all generators":
// https://github.com/dzangolab/productkb-generator-dzangolab-azure/blob/29ae13a/wiki/briefs/cli/common-options/common-options.feature.md
// The CLI asks them after the menu and passes the answers on; a generator run on its own asks them itself.

const OTHER_FOLDER_CHOICE = "Other";

// Pulumi: "Stack names may only contain alphanumeric characters, hyphens, underscores, or periods."
const PULUMI_STACK_NAME_PATTERN = /^[A-Za-z0-9_.-]+$/;

// The project goes in a folder directly inside the current one.
export const validateFolderName = (folderName) => {
  const isEmpty = folderName.trim() === "";
  const hasPathSeparator = /[/\\]/.test(folderName);
  const isCurrentOrParent = folderName === "." || folderName === "..";

  return isEmpty || hasPathSeparator || isCurrentOrParent ? "Invalid folder name" : true;
};

export const validateStackName = (stackName) =>
  PULUMI_STACK_NAME_PATTERN.test(stackName) ? true : "Invalid Pulumi stack name";

const validateBackendName = (backendName) =>
  PULUMI_STACK_NAME_PATTERN.test(backendName) ? true : "Invalid Pulumi backend name";

export const buildCommonQuestions = ({ currentFolderName, generatorName }) => [
  {
    default: `${currentFolderName}-${generatorName}`,
    message: "Name of the project",
    name: "projectName",
    type: "input",
  },
  {
    // Named like the option, so a generator given `folderName` does not ask it again.
    // A project name that is not a single folder name, such as `../infra`, is not offered.
    choices: (answers) => [
      ...new Set([answers.projectName, generatorName].filter((name) => name && validateFolderName(name) === true)),
      OTHER_FOLDER_CHOICE,
    ],
    message: "Folder name",
    name: "folderName",
    type: "select",
  },
  {
    message: "Type the folder name:",
    name: "otherFolderName",
    type: "input",
    validate: validateFolderName,
    when: (answers) => answers.folderName === OTHER_FOLDER_CHOICE,
  },
  {
    message: "Name of the stack to create",
    name: "stackName",
    type: "input",
    validate: validateStackName,
  },
  // The backend's own project keeps its state in a local folder, not in a backend.
  ...(generatorName === "pulumi-azure-backend"
    ? []
    : [
        {
          default: ({ stackName }) => stackName,
          message: "Name of the Pulumi backend",
          name: "backendName",
          type: "input",
          validate: validateBackendName,
        },
      ]),
];

export const toCommonOptions = ({ backendName, folderName, otherFolderName, projectName, stackName }) => ({
  backendName: backendName || stackName,
  folderName: folderName === OTHER_FOLDER_CHOICE ? otherFolderName : folderName,
  projectName,
  stackName,
});

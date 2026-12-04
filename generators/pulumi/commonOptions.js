// The questions every generator needs answered, as specified in "Common options for all generators":
// https://github.com/dzangolab/productkb-generator-dzangolab-azure/blob/29ae13a/wiki/briefs/cli/common-options/common-options.feature.md
// The CLI asks them after the menu and passes the answers on; a generator run on its own asks them itself.

const OTHER_FOLDER_CHOICE = "Other";

// Pulumi: "Stack names may only contain alphanumeric characters, hyphens, underscores, or periods."
const PULUMI_STACK_NAME_PATTERN = /^[A-Za-z0-9_.-]+$/;

// The project goes in a folder directly inside the current one.
export const validateFolderName = (folderName) =>
  folderName.trim() !== "" && !/[/\\]/.test(folderName) && folderName !== "." && folderName !== ".."
    ? true
    : "Invalid folder name";

export const validateStackName = (stackName) =>
  PULUMI_STACK_NAME_PATTERN.test(stackName) ? true : "Invalid Pulumi stack name";

export const buildCommonQuestions = ({ currentFolderName, generatorName }) => [
  {
    default: `${currentFolderName}-${generatorName}`,
    message: "What is the name of the project?",
    name: "projectName",
    type: "input",
  },
  {
    choices: (answers) => [...new Set([answers.projectName, generatorName]), OTHER_FOLDER_CHOICE],
    message: "What is the folder name?",
    name: "chosenFolderName",
    type: "select",
  },
  {
    message: "Type the folder name:",
    name: "otherFolderName",
    type: "input",
    validate: validateFolderName,
    when: (answers) => answers.chosenFolderName === OTHER_FOLDER_CHOICE,
  },
  {
    message: "What is the name of the stack to create?",
    name: "stackName",
    type: "input",
    validate: validateStackName,
  },
];

export const toCommonOptions = ({ chosenFolderName, otherFolderName, projectName, stackName }) => ({
  folderName: chosenFolderName === OTHER_FOLDER_CHOICE ? otherFolderName : chosenFolderName,
  projectName,
  stackName,
});

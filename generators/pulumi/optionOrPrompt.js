// The question properties inquirer calls with the answers given so far.
const ANSWER_FUNCTION_KEYS = ["choices", "default", "message", "when"];

// Inquirer passes those functions only the answers typed in this prompt, so an answer given as an
// option, such as the project name passed on by the CLI, would be missing: add the options back.
const withOptionAnswers = (prompt, optionAnswers) => ({
  ...prompt,
  ...Object.fromEntries(
    ANSWER_FUNCTION_KEYS.filter((key) => typeof prompt[key] === "function").map((key) => [
      key,
      (answers) => prompt[key]({ ...optionAnswers, ...answers }),
    ]),
  ),
});

function optionOrPrompt(prompts) {
  // This method will only show prompts that haven't been supplied as options. This makes the generator more composable.
  const filteredPrompts = [];
  const props = {};

  prompts.forEach(function prompts(prompt) {
    const option = this.options[prompt.name];

    if (option === undefined) {
      // No option supplied, user will be prompted
      filteredPrompts.push(withOptionAnswers(prompt, props));
    } else {      
      // Options supplied, add to props
      props[prompt.name] = normalize(option, prompt.type); 
    }
  }, this);

  if (filteredPrompts.length) {
    return this.prompt(filteredPrompts).then(function (mergeProps) {
      // Merge mergeProps into props/
      Object.assign(props, mergeProps);
      return props;
    });
  }

  // No prompting required call the callback right away.
  return Promise.resolve(props);
};

function normalize(option, questionType){
    // TODO: 
    // accept other types
    
    if (typeof option === 'boolean') {
      return option;
    }

    // Only a yes/no question turns "true" or "false" into a boolean: a project may be named "true".
    if (typeof option === 'string' && questionType === 'confirm'){
      let lc = option.toLowerCase();

      // it's a boolean in string format
      if (lc === 'true' || lc === 'false') {
        return (lc === 'true');
      } else {
        return option;
      }
    }

    // Numbers and other values are kept as they are.
    return option;
}

export default optionOrPrompt;

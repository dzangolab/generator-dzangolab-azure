import { Config, getStack, StackReferenceOutputDetails } from "@pulumi/pulumi";

export const getConfig = async () => {
  const stackConfig = new Config();

  return {
    location: stackConfig.get("location") || "germanywestcentral",
    name: stackConfig.get("name") || getStack(),
    protect: stackConfig.getBoolean("protect"),
    resourceGroupName: stackConfig.get("resourceGroupName"),
    retainOnDelete: stackConfig.getBoolean("retainOnDelete"),
    tags: stackConfig.getObject<{ [key: string]: string }>("tags"),
  };
};

function getValue<T>(input: StackReferenceOutputDetails, defaultValue?: T): T {
  if (input && input.value) {
    return <T>input.value!;
  }

  if (input && input.secretValue) {
    return <T>input.secretValue!;
  }

  if (!defaultValue) {
    throw new Error("A value is required");
  }

  return defaultValue;
}

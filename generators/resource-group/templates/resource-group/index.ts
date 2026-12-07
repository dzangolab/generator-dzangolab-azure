import { ResourceGroup } from "@pulumi/azure-native/resources";

import { getConfig } from "./config";

export = async () => {
  const config = await getConfig();

  const options = {
    protect: config.protect,
    retainOnDelete: config.retainOnDelete,
  };

  const resourceGroup = new ResourceGroup(
    config.name,
    {
      ...(config.resourceGroupName && { resourceGroupName: config.resourceGroupName }),
      location: config.location,
      tags: config.tags,
    },
    options
  );

  return {
    id: resourceGroup.id,
    location: resourceGroup.location,
    name: config.name,
    resourceGroupName: resourceGroup.name,
  };
};

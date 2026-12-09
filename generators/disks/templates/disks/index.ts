import { Disk } from "@pulumi/azure-native/compute";

import { getConfig } from "./config";

export = async () => {
  const config = await getConfig();
  const options = {
    protect: config.protect,
    retainOnDelete: config.retainOnDelete,
  };

  const disks = Array.from({ length: config.count }, (_, i) => {
    return new Disk(
      `${config.name}-${i}`,
      {
        ...(config.diskNames[i] && { diskName: config.diskNames[i] }),
        resourceGroupName: config.resourceGroupName,
        location: config.location,
        sku: { name: config.sku },
        diskSizeGB: config.diskSizesGb[i],
        creationData: { createOption: "Empty" },
        tags: config.tags,
      },
      options,
    );
  });

  return {
    diskName: disks.map((disk) => disk.name),
    disks: disks.map((disk) => ({ id: disk.id, name: disk.name })),
  };
};

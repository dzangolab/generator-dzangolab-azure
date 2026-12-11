import { PublicIPAddress } from "@pulumi/azure-native/network";

import { getConfig } from "./config";

export = async () => {
  const config = await getConfig();

  const options = {
    protect: config.protect,
    retainOnDelete: config.retainOnDelete,
  };

  const publicIpAddress = new PublicIPAddress(
    config.name,
    {
      ...(config.publicIpAddressName && { publicIpAddressName: config.publicIpAddressName }),
      location: config.location,
      publicIPAllocationMethod: "Static",
      resourceGroupName: config.resourceGroupName,
      sku: { name: "Standard" },
      tags: config.tags,
    },
    options
  );

  return {
    id: publicIpAddress.id,
    ipAddress: publicIpAddress.ipAddress,
    publicIpAddressName: publicIpAddress.name,
  };
};

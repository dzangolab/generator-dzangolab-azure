import { PrivateDnsZoneGroup, PrivateEndpoint } from "@pulumi/azure-native/network";
import { PrivateZone, VirtualNetworkLink } from "@pulumi/azure-native/privatedns";
import { FileShare, StorageAccount } from "@pulumi/azure-native/storage";
import { interpolate } from "@pulumi/pulumi";

import { getConfig } from "./config";

export = async () => {
  const config = await getConfig();

  const options = { protect: config.protect, retainOnDelete: config.retainOnDelete };

  const storageAccount = new StorageAccount(
    config.name,
    {
      ...(config.accountName && { accountName: config.accountName }),
      resourceGroupName: config.resourceGroupName,
      location: config.location,
      kind: "FileStorage",
      sku: { name: "Premium_LRS" },
      publicNetworkAccess: "Disabled",
      allowBlobPublicAccess: false,
      enableHttpsTrafficOnly: false,
      tags: config.tags,
    },
    options,
  );

  const fileShare = new FileShare(
    config.shareName,
    {
      shareName: config.shareName,
      accountName: storageAccount.name,
      resourceGroupName: config.resourceGroupName,
      enabledProtocols: "NFS",
      shareQuota: config.shareQuotaGiB,
    },
    { ...options, parent: storageAccount },
  );

  const dnsZone = new PrivateZone(
    `${config.name}-file-dns`,
    {
      privateZoneName: "privatelink.file.core.windows.net",
      resourceGroupName: config.resourceGroupName,
      location: "global",
      tags: config.tags,
    },
    options,
  );

  new VirtualNetworkLink(
    `${config.name}-file-dns-link`,
    {
      privateZoneName: dnsZone.name,
      virtualNetworkLinkName: `${config.name}-file-dns-link`,
      resourceGroupName: config.resourceGroupName,
      virtualNetwork: { id: config.vnetId },
      registrationEnabled: false,
      location: "global",
      tags: config.tags,
    },
    { ...options, parent: dnsZone },
  );

  const privateEndpoint = new PrivateEndpoint(
    `${config.name}-file-pe`,
    {
      privateEndpointName: `${config.name}-file-pe`,
      resourceGroupName: config.resourceGroupName,
      location: config.location,
      subnet: { id: config.privateSubnetId },
      privateLinkServiceConnections: [
        {
          name: "file",
          privateLinkServiceId: storageAccount.id,
          groupIds: ["file"],
        },
      ],
      tags: config.tags,
    },
    options,
  );

  new PrivateDnsZoneGroup(
    `${config.name}-file-dns-group`,
    {
      privateEndpointName: privateEndpoint.name,
      privateDnsZoneGroupName: "default",
      resourceGroupName: config.resourceGroupName,
      privateDnsZoneConfigs: [
        {
          name: "privatelink-file",
          privateDnsZoneId: dnsZone.id,
        },
      ],
    },
    { ...options, parent: privateEndpoint },
  );

  const mountHost = interpolate`${storageAccount.name}.file.core.windows.net`;

  return {
    accountName: storageAccount.name,
    fileShareName: fileShare.name,
    mountHost,
    mountPath: interpolate`${mountHost}:/${storageAccount.name}/${config.shareName}`,
    privateEndpointId: privateEndpoint.id,
    storageAccountId: storageAccount.id,
  };
};

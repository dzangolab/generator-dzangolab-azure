import { VirtualMachineScaleSet } from "@pulumi/azure-native/compute";
import { RoleAssignment } from "@pulumi/azure-native/authorization";
import { AutoscaleSetting } from "@pulumi/azure-native/monitor";
import { interpolate } from "@pulumi/pulumi";

import { getConfig } from "./config";

export = async () => {
  const config = await getConfig();

  const options = {
    protect: config.protect,
    retainOnDelete: config.retainOnDelete,
  };

  const adminUsername = "azureadmin";
  // Throwaway key with no corresponding private key — satisfies Azure's auth requirement but grants no access
  const publicKeys = [{
    path: `/home/${adminUsername}/.ssh/authorized_keys`,
    keyData: "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIEUJqcXppL6/3cpxsgQAUUZP5NPJgf6V94ODeRWiNR48 throwaway-no-login",
  }];

  const vmss = new VirtualMachineScaleSet(
    config.name,
    {
      ...(config.vmScaleSetName && { vmScaleSetName: config.vmScaleSetName }),
      resourceGroupName: config.resourceGroupName,
      location: config.location,
      sku: {
        name: config.vmSize,
        tier: "Standard",
        capacity: config.defaultCount,
      },
      overprovision: false,
      upgradePolicy: { mode: "Manual" },
      identity: { type: "SystemAssigned" },
      virtualMachineProfile: {
        scheduledEventsProfile: {
          terminateNotificationProfile: {
            enable: true,
            notBeforeTimeout: "PT5M",
          },
        },
        storageProfile: {
          imageReference: {
            publisher: config.imagePublisher,
            offer: config.imageOffer,
            sku: config.imageSku,
            version: config.imageVersion,
          },
          osDisk: {
            createOption: "FromImage",
            managedDisk: { storageAccountType: "Premium_LRS" },
            diskSizeGB: config.osDiskSizeGb,
          },
        },
        osProfile: {
          computerNamePrefix: config.computerNamePrefix,
          adminUsername: adminUsername,
          customData: config.customData,
          linuxConfiguration: {
            disablePasswordAuthentication: true,
            ssh: { publicKeys },
          },
        },
        networkProfile: {
          networkInterfaceConfigurations: [{
            name: `${config.name}-workers-nic`,
            primary: true,
            networkSecurityGroup: { id: config.privateNsgId },
            ipConfigurations: [{
              name: "ipconfig-1",
              primary: true,
              subnet: { id: config.privateSubnetIds[0] },
              loadBalancerBackendAddressPools: [
                { id: config.lbBackendPoolId },
                { id: config.internalLbBackendPoolId },
              ],
            }],
          }],
        },
      },
      tags: config.tags,
    },
    options,
  );

  new AutoscaleSetting(`${config.name}-workers-autoscale`, {
    resourceGroupName: config.resourceGroupName,
    location: config.location,
    autoscaleSettingName: `${config.name}-workers-autoscale`,
    enabled: true,
    targetResourceUri: vmss.id,
    profiles: [{
      name: "fixed",
      capacity: {
        minimum: String(config.minCount),
        maximum: String(config.maxCount),
        default: String(config.defaultCount),
      },
      rules: [],
    }],
    tags: config.tags,
  }, { ...options, dependsOn: [vmss] });

  new RoleAssignment(`${config.name}-workers-kv-role`, {
    scope: config.keyVaultId,
    roleDefinitionId: interpolate`/subscriptions/${config.subscriptionId}/providers/Microsoft.Authorization/roleDefinitions/b86a8fe4-44ce-4948-aee5-eccb2c155cd7`,
    principalId: vmss.identity.apply(i => i!.principalId!),
    principalType: "ServicePrincipal",
  }, { ...options, dependsOn: [vmss] });

  return {
    vmScaleSetName: vmss.name,
    vmssId: vmss.id,
  };
};

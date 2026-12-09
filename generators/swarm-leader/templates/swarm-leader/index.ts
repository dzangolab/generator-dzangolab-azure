import { RoleAssignment } from "@pulumi/azure-native/authorization";
import { VirtualMachine } from "@pulumi/azure-native/compute";
import { NetworkInterface } from "@pulumi/azure-native/network";
import { local } from "@pulumi/command";
import { interpolate } from "@pulumi/pulumi";
import { RandomString } from "@pulumi/random";

import { getConfig } from "./config";

// The built-in role Key Vault Secrets Officer.
const KEY_VAULT_SECRETS_OFFICER_ROLE_ID = "b86a8fe4-44ce-4948-aee5-eccb2c155cd7";

export = async () => {
  const config = await getConfig();

  const options = {
    protect: config.protect,
    retainOnDelete: config.retainOnDelete,
  };

  const adminUsername = "azureadmin";
  // Throwaway key with no corresponding private key — satisfies Azure's mandatory adminUsername requirement; login blocked by AllowGroups + nologin shell
  const publicKeys = [{
    path: `/home/${adminUsername}/.ssh/authorized_keys`,
    keyData: "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIEUJqcXppL6/3cpxsgQAUUZP5NPJgf6V94ODeRWiNR48 throwaway-no-login",
  }];

  // The computer name must be known before the virtual machine exists, so the random suffix of its
  // name is chosen here, rather than by Pulumi's autonaming.
  const vmName =
    config.vmName ??
    new RandomString(
      `${config.name}-vm-name-suffix`,
      { length: 8, special: false, upper: false },
      options,
    ).result.apply((suffix) => `${config.name}${suffix}`);

  const nic = new NetworkInterface(
    `${config.name}-swarm-leader-nic`,
    {
      resourceGroupName: config.resourceGroupName,
      location: config.location,
      networkSecurityGroup: { id: config.privateNetworkSecurityGroupId },
      ipConfigurations: [
        {
          name: "ipconfig-1",
          subnet: { id: config.privateSubnetId },
          privateIPAllocationMethod: "Dynamic",
          loadBalancerBackendAddressPools: config.loadBalancerBackendAddressPoolIds.map((id) => ({ id })),
        },
      ],
      tags: config.tags,
    },
    options,
  );

  const vm = new VirtualMachine(
    config.name,
    {
      vmName,
      resourceGroupName: config.resourceGroupName,
      location: config.location,
      // No storageUri: Azure keeps the boot log and screenshot in a managed storage account
      diagnosticsProfile: { bootDiagnostics: { enabled: true } },
      hardwareProfile: { vmSize: config.vmSize },
      storageProfile: {
        imageReference: {
          publisher: config.imagePublisher,
          offer: config.imageOffer,
          sku: config.imageSku,
          version: config.imageVersion,
        },
        osDisk: {
          createOption: "FromImage",
          deleteOption: "Delete",
          managedDisk: { storageAccountType: "Premium_LRS" },
          diskSizeGB: config.osDiskSizeGb,
        },
        dataDisks: config.disks.map((disk) => ({
          lun: disk.lun,
          createOption: "Attach",
          managedDisk: { id: disk.id },
        })),
      },
      osProfile: {
        computerName: vmName,
        adminUsername: adminUsername,
        customData: config.customData,
        linuxConfiguration: {
          disablePasswordAuthentication: true,
          ssh: { publicKeys },
        },
      },
      identity: { type: "SystemAssigned" },
      networkProfile: {
        networkInterfaces: [{ id: nic.id, primary: true }],
      },
      tags: config.tags,
    },
    // Azure rejects changes to customData on an existing VM, and cloud-init only reads it on first boot anyway
    { ...options, ignoreChanges: ["osProfile.customData"] },
  );

  new RoleAssignment(`${config.name}-swarm-leader-kv-role`, {
    scope: config.keyVaultId,
    roleDefinitionId: `/subscriptions/${config.subscriptionId}/providers/Microsoft.Authorization/roleDefinitions/${KEY_VAULT_SECRETS_OFFICER_ROLE_ID}`,
    principalId: vm.identity.apply((identity) => identity!.principalId),
    principalType: "ServicePrincipal",
  }, { ...options, dependsOn: [vm] });

  if (config.disks.length > 0) {
    const unmountScript = config.disks
      .map((disk) => `umount -l ${disk.mountPath} 2>/dev/null || true`)
      .join("; ");

    new local.Command(
      `${config.name}-unmount-disks`,
      {
        create: "echo ok",
        delete: interpolate`az vm run-command invoke --resource-group ${config.resourceGroupName} --name ${vm.name} --command-id RunShellScript --scripts "${unmountScript}"`,
      },
      { ...options, dependsOn: [vm] },
    );
  }

  return {
    privateIp: nic.ipConfigurations.apply((ipConfigurations) => ipConfigurations?.[0]?.privateIPAddress),
    vmId: vm.id,
    vmName: vm.name,
  };
};

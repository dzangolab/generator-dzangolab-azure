import { VirtualMachine } from "@pulumi/azure-native/compute";
import { NetworkInterface, PublicIPAddress } from "@pulumi/azure-native/network";
import { local } from "@pulumi/command";
import { interpolate } from "@pulumi/pulumi";

import { getConfig } from "./config";

export = async () => {
  const config = await getConfig();

  const options = {
    protect: config.protect,
    retainOnDelete: config.retainOnDelete,
  };

  const adminUsername = "azureadmin";
  // Azure requires an administrator account. This public key has no private key, so nobody can log in with it.
  const publicKeys = [{
    path: `/home/${adminUsername}/.ssh/authorized_keys`,
    keyData: "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIEUJqcXppL6/3cpxsgQAUUZP5NPJgf6V94ODeRWiNR48 throwaway-no-login",
  }];

  const publicIp = new PublicIPAddress(
    `${config.name}-bastion-ip`,
    {
      publicIpAddressName: `${config.name}-bastion-ip`,
      resourceGroupName: config.resourceGroupName,
      location: config.location,
      sku: { name: "Standard" },
      publicIPAllocationMethod: "Static",
      tags: config.tags,
    },
    options,
  );

  const nic = new NetworkInterface(
    `${config.name}-bastion-nic`,
    {
      networkInterfaceName: `${config.name}-bastion-nic`,
      resourceGroupName: config.resourceGroupName,
      location: config.location,
      networkSecurityGroup: { id: config.publicNetworkSecurityGroupId },
      ipConfigurations: [
        {
          name: "ipconfig-1",
          subnet: { id: config.publicSubnetId },
          privateIPAllocationMethod: "Dynamic",
          publicIPAddress: { id: publicIp.id },
        },
      ],
      tags: config.tags,
    },
    options,
  );

  const vm = new VirtualMachine(
    config.name,
    {
      // Without vmName, Pulumi names the virtual machine after its Pulumi name, plus a random suffix.
      ...(config.vmName && { vmName: config.vmName }),
      resourceGroupName: config.resourceGroupName,
      location: config.location,
      hardwareProfile: { vmSize: config.vmSize },
      priority: "Spot",
      evictionPolicy: "Delete",
      billingProfile: { maxPrice: -1 },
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
        },
      },
      osProfile: {
        computerName: `${config.name}-bastion`,
        adminUsername: adminUsername,
        customData: config.customData,
        linuxConfiguration: {
          disablePasswordAuthentication: true,
          ssh: { publicKeys },
        },
      },
      networkProfile: {
        networkInterfaces: [{ id: nic.id, primary: true }],
      },
      tags: config.tags,
    },
    // Azure rejects changes to customData on an existing VM, and cloud-init only reads it on first boot anyway.
    // Azure can't resize a Spot VM in place, and the network interface can't belong to two VMs, so a
    // replacement deletes the old VM first.
    {
      ...options,
      deleteBeforeReplace: true,
      ignoreChanges: ["osProfile.customData"],
      replaceOnChanges: ["hardwareProfile.vmSize"],
    },
  );

  // Not protected or retained: it changes only ~/.ssh/known_hosts on the computer that runs pulumi up.
  // A new VM has new host keys, so a new VM id replaces the command. The old command deletes the old
  // lines first, as both use the same IP address.
  new local.Command(
    `${config.name}-bastion-known-hosts`,
    {
      create: interpolate`for i in $(seq 1 30); do result=$(ssh-keyscan -p ${config.sshPort} -T 5 ${publicIp.ipAddress} 2>/dev/null); if [ -n "$result" ]; then echo "$result" >> ~/.ssh/known_hosts; exit 0; fi; sleep 10; done; exit 1`,
      delete: interpolate`sed -i -e '/^.*${publicIp.ipAddress}.*/d' ~/.ssh/known_hosts || true`,
      triggers: [publicIp.ipAddress, vm.id],
    },
    { deleteBeforeReplace: true, dependsOn: [vm] },
  );

  return {
    privateIp: nic.ipConfigurations.apply((ipConfigurations) => ipConfigurations?.[0]?.privateIPAddress),
    publicIp: publicIp.ipAddress,
    vmId: vm.id,
    vmName: vm.name,
  };
};

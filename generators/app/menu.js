import AnsibleGenerator from "../ansible/index.js";
import BastionGenerator from "../bastion/index.js";
import DisksGenerator from "../disks/index.js";
import EntraGenerator from "../entra/index.js";
import KeyVaultGenerator from "../key-vault/index.js";
import LoadBalancerGenerator from "../load-balancer/index.js";
import ManagersGenerator from "../managers/index.js";
import NfsGenerator from "../nfs/index.js";
import PulumiAzureBackendGenerator from "../pulumi-azure-backend/index.js";
import ResourceGroupGenerator from "../resource-group/index.js";
import SecretsGenerator from "../secrets/index.js";
import StaticIpGenerator from "../static-ip/index.js";
import SwarmGenerator from "../swarm/index.js";
import SwarmLeaderGenerator from "../swarm-leader/index.js";
import VnetGenerator from "../vnet/index.js";
import WorkersGenerator from "../workers/index.js";

export const MENU_GROUPS = ["Docker", "Pulumi", "Other"];

// The generators the menu offers, in menu order within their group. Each entry is
// { Generator, group, name, path, value }:
// - `name` is only the label shown in the menu;
// - `value` is the generator's name (as in `yo dzangolab-azure:<value>`), used in the default
//   project and folder names;
// - `path` is relative to `generators/app/`, e.g. `../resource-group/index.js`.
export const MENU_ENTRIES = [
  {
    Generator: SwarmGenerator,
    group: "Docker",
    name: "swarm",
    path: "../swarm/index.js",
    value: "swarm",
  },
  {
    Generator: SwarmLeaderGenerator,
    group: "Docker",
    name: "swarm-leader",
    path: "../swarm-leader/index.js",
    value: "swarm-leader",
  },
  {
    Generator: ManagersGenerator,
    group: "Docker",
    name: "managers",
    path: "../managers/index.js",
    value: "managers",
  },
  {
    Generator: WorkersGenerator,
    group: "Docker",
    name: "workers",
    path: "../workers/index.js",
    value: "workers",
  },
  {
    Generator: AnsibleGenerator,
    group: "Docker",
    name: "ansible",
    path: "../ansible/index.js",
    value: "ansible",
  },
  {
    Generator: PulumiAzureBackendGenerator,
    group: "Pulumi",
    name: "Pulumi azure backend",
    path: "../pulumi-azure-backend/index.js",
    value: "pulumi-azure-backend",
  },
  {
    Generator: BastionGenerator,
    group: "Other",
    name: "bastion",
    path: "../bastion/index.js",
    value: "bastion",
  },
  {
    Generator: ResourceGroupGenerator,
    group: "Other",
    name: "resource group",
    path: "../resource-group/index.js",
    value: "resource-group",
  },
  {
    Generator: StaticIpGenerator,
    group: "Other",
    name: "static ip",
    path: "../static-ip/index.js",
    value: "static-ip",
  },
  {
    Generator: VnetGenerator,
    group: "Other",
    name: "vnet",
    path: "../vnet/index.js",
    value: "vnet",
  },
  {
    Generator: DisksGenerator,
    group: "Other",
    name: "disks",
    path: "../disks/index.js",
    value: "disks",
  },
  {
    Generator: NfsGenerator,
    group: "Other",
    name: "nfs",
    path: "../nfs/index.js",
    value: "nfs",
  },
  {
    Generator: KeyVaultGenerator,
    group: "Other",
    name: "key vault",
    path: "../key-vault/index.js",
    value: "key-vault",
  },
  {
    Generator: LoadBalancerGenerator,
    group: "Other",
    name: "load balancer",
    path: "../load-balancer/index.js",
    value: "load-balancer",
  },
  {
    Generator: SecretsGenerator,
    group: "Other",
    name: "secrets",
    path: "../secrets/index.js",
    value: "secrets",
  },
  {
    Generator: EntraGenerator,
    group: "Other",
    name: "entra",
    path: "../entra/index.js",
    value: "entra",
  },
];

export const toChoices = (entries) =>
  MENU_GROUPS.flatMap((group) => {
    const groupEntries = entries.filter((entry) => entry.group === group);

    if (groupEntries.length === 0) {
      return [];
    }

    return [
      { separator: `── ${group} ──`, type: "separator" },
      ...groupEntries.map(({ name, value }) => ({ name, value })),
    ];
  });

export const buildMenuQuestion = (entries) => ({
  choices: toChoices(entries),
  message: "What IaC code do you wish to generate?",
  name: "generatorName",
  type: "select",
});

function assertMigrationGroup(group, index) {
  if (!group || typeof group.name !== "string" || group.name.trim() === "") {
    throw new Error(`Migration group ${index} must have a name`);
  }
  if (!Array.isArray(group.migrations) || group.migrations.length === 0) {
    throw new Error(`Migration group ${group.name} must contain migrations`);
  }
  for (const [migrationIndex, migration] of group.migrations.entries()) {
    if (typeof migration !== "string" || migration.trim() === "") {
      throw new Error(
        `Migration group ${group.name} has an empty migration at ${migrationIndex}`
      );
    }
  }
}

function flattenMigrationGroups(groups = []) {
  const seenNames = new Set();
  const migrations = [];

  for (const [index, group] of groups.entries()) {
    assertMigrationGroup(group, index);
    if (seenNames.has(group.name)) {
      throw new Error(`Duplicate migration group: ${group.name}`);
    }
    seenNames.add(group.name);
    migrations.push(...group.migrations);
  }

  return migrations;
}

function migrationGroupNames(groups = []) {
  return groups.map((group) => group.name);
}

module.exports = {
  flattenMigrationGroups,
  migrationGroupNames,
};

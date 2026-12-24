// Append a new fence for each promoted generation, including put-backs and
// reader/roster changes on the same code. Preserve every prior migration.
export const schemaHash = 'b7b12098de2457cc2eab731f22defe09e2263b15982e0c0dfeea5321d4abb4aa';
export const generations = [
  {migration:'0001_activate.sql', operation:'e6731cd1-9c88-4392-9e7e-385b7a652665',
    revision:'2ce5bb5bd0ce8f7dd240fe33c45366240003949abf3fe3b430459873fe7179e8',
    runtime:'9ea1266a1360b1ae74ae76e61102530d109b757aabc806fc2128d58f17fc48d2'},
  {migration:'0002_activate.sql', operation:'125d804e-5283-46f9-9377-178ad8cc943e',
    revision:'61edfee55f36c9c01d8cd8766f4d1385da4ef2469e9d706cf842b311377124b9',
    runtime:'0581b1b255269f32e052f8e4634f824f01d1faaf0a3a6aeebcea03e576bfa761'},
  {migration:'0003_activate.sql', operation:'0be8023a-0f53-4f97-9128-8e1eee741b15',
    revision:'bd48f10cda709152a218ba88aaa72e6ed1fc6c477d15608d5d317c3deb339ffd',
    runtime:'9aeb73c3d0a592b24b60d4367915c8099f4603d1196fa3ae17c6f324082c95f3'},
  {migration:'0009_activate.sql', operation:'455cef0f-ba24-4052-9942-18f7c367c8fc',
    revision:'6cc3d1385847c13c561dde475c6f34c246e8384c126b8693d9a1de7589e2649e',
    runtime:'dacf7d045e7e2a619ed6f60ea447eb04e3d93891bb381953dc06e09d4dca2863'},
];

export function activationSql({operation,revision,runtime}, previous) {
  // The first generation requires a fresh collector. A successor can replace
  // only its predecessor. NULL aborts the migration on a missing or alien row.
  const next = previous ? `CASE WHEN EXISTS (
  SELECT 1 FROM eclipse_collector_release
  WHERE singleton=1 AND operation='${previous.operation}' AND revision='${previous.revision}'
) THEN '${operation}' END` : `'${operation}'`;
  const insert = previous ? 'INSERT OR REPLACE' : 'INSERT';
  return `-- Eclipse release adapter SHA-256 ${runtime}
${insert} INTO eclipse_collector_release(singleton,operation,revision) VALUES (1,${next},'${revision}');
`;
}

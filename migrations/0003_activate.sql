-- Eclipse release adapter SHA-256 9aeb73c3d0a592b24b60d4367915c8099f4603d1196fa3ae17c6f324082c95f3
INSERT OR REPLACE INTO eclipse_collector_release(singleton,operation,revision) VALUES (1,CASE WHEN EXISTS (
  SELECT 1 FROM eclipse_collector_release
  WHERE singleton=1 AND operation='125d804e-5283-46f9-9377-178ad8cc943e' AND revision='61edfee55f36c9c01d8cd8766f4d1385da4ef2469e9d706cf842b311377124b9'
) THEN '0be8023a-0f53-4f97-9128-8e1eee741b15' END,'bd48f10cda709152a218ba88aaa72e6ed1fc6c477d15608d5d317c3deb339ffd');

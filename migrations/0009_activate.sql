-- Eclipse release adapter SHA-256 dacf7d045e7e2a619ed6f60ea447eb04e3d93891bb381953dc06e09d4dca2863
INSERT OR REPLACE INTO eclipse_collector_release(singleton,operation,revision) VALUES (1,CASE WHEN EXISTS (
  SELECT 1 FROM eclipse_collector_release
  WHERE singleton=1 AND operation='0be8023a-0f53-4f97-9128-8e1eee741b15' AND revision='bd48f10cda709152a218ba88aaa72e6ed1fc6c477d15608d5d317c3deb339ffd'
) THEN '455cef0f-ba24-4052-9942-18f7c367c8fc' END,'6cc3d1385847c13c561dde475c6f34c246e8384c126b8693d9a1de7589e2649e');

-- Eclipse release adapter SHA-256 0581b1b255269f32e052f8e4634f824f01d1faaf0a3a6aeebcea03e576bfa761
INSERT OR REPLACE INTO eclipse_collector_release(singleton,operation,revision) VALUES (1,CASE WHEN EXISTS (
  SELECT 1 FROM eclipse_collector_release
  WHERE singleton=1 AND operation='e6731cd1-9c88-4392-9e7e-385b7a652665' AND revision='2ce5bb5bd0ce8f7dd240fe33c45366240003949abf3fe3b430459873fe7179e8'
) THEN '125d804e-5283-46f9-9377-178ad8cc943e' END,'61edfee55f36c9c01d8cd8766f4d1385da4ef2469e9d706cf842b311377124b9');

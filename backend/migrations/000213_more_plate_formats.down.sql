DELETE FROM plate_formats f USING countries c
WHERE c.id = f.country_id
  AND c.iso2 IN ('AZ','GE','RU','UA','BG','GR','RO','FR','IT','ES','GB','AT','CH','BE','PL','CY','CZ','HU','RS','AL',
                 'MK','BA','MD','BY','AM','KZ','UZ','TM','IQ','IR','AE','SA','QA','KW','SE','DK','NO','US','IL');

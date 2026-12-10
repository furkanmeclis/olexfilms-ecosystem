-- More plate formats (feedback 2026-12-10): the countries dealers serve
-- besides TR / DE / NL. Regexes run on the compact form (upper case, no
-- spaces or dashes; geo.NormalizePlate). Existing rows are kept.
INSERT INTO plate_formats (country_id, regex, input_mask, example, country_label, strip_color, background_color, text_color, sort_order)
SELECT c.id, v.regex, v.example, v.example, v.label, v.strip, v.bg, '#000000', v.sort
FROM (VALUES
    ('AZ', '^[0-9]{2}[A-Z]{1,2}[0-9]{3}$',                       '10-AA-123',  'AZ',  '#003399', '#FFFFFF', 40),
    ('GE', '^[A-Z]{2}[0-9]{3}[A-Z]{2}$',                          'AA-123-AA',  'GE',  '#003399', '#FFFFFF', 50),
    ('RU', '^[A-ZА-Я][0-9]{3}[A-ZА-Я]{2}[0-9]{2,3}$',             'A123AA 77',  'RUS', '#FFFFFF', '#FFFFFF', 60),
    ('UA', '^[A-ZА-ЯІЇЄ]{2}[0-9]{4}[A-ZА-ЯІЇЄ]{2}$',             'AA 1234 AA', 'UA',  '#003399', '#FFFFFF', 70),
    ('BG', '^[A-Z]{1,2}[0-9]{4}[A-Z]{1,2}$',                      'CA 1234 AB', 'BG',  '#003399', '#FFFFFF', 80),
    ('GR', '^[A-Z]{3}[0-9]{4}$',                                  'ABC-1234',   'GR',  '#003399', '#FFFFFF', 90),
    ('RO', '^[A-Z]{1,2}[0-9]{2,3}[A-Z]{3}$',                      'B 123 ABC',  'RO',  '#003399', '#FFFFFF', 100),
    ('FR', '^[A-Z]{2}[0-9]{3}[A-Z]{2}$',                          'AB-123-CD',  'F',   '#003399', '#FFFFFF', 110),
    ('IT', '^[A-Z]{2}[0-9]{3}[A-Z]{2}$',                          'AB 123 CD',  'I',   '#003399', '#FFFFFF', 120),
    ('ES', '^[0-9]{4}[A-Z]{3}$',                                  '1234 BCD',   'E',   '#003399', '#FFFFFF', 130),
    ('GB', '^[A-Z]{2}[0-9]{2}[A-Z]{3}$',                          'AB12 CDE',   'UK',  '#003399', '#FFFFFF', 140),
    ('AT', '^[A-Z]{1,2}[0-9A-Z]{3,6}$',                           'W 12345 A',  'A',   '#003399', '#FFFFFF', 150),
    ('CH', '^[A-Z]{2}[0-9]{1,6}$',                                'ZH 123456',  'CH',  '#FFFFFF', '#FFFFFF', 160),
    ('BE', '^[0-9][A-Z]{3}[0-9]{3}$',                             '1-ABC-123',  'B',   '#003399', '#FFFFFF', 170),
    ('PL', '^[A-Z]{2,3}[0-9A-Z]{4,5}$',                           'WA 12345',   'PL',  '#003399', '#FFFFFF', 180),
    ('CY', '^[A-Z]{3}[0-9]{3}$',                                  'ABC 123',    'CY',  '#003399', '#FFFFFF', 190),
    ('CZ', '^[0-9][A-Z][0-9A-Z][0-9]{4}$',                        '1A2 3456',   'CZ',  '#003399', '#FFFFFF', 200),
    ('HU', '^[A-Z]{3,4}[0-9]{3}$',                                'ABC-123',    'H',   '#003399', '#FFFFFF', 210),
    ('RS', '^[A-ZČĆŽŠĐ]{2}[0-9]{3,5}[A-ZČĆŽŠĐ]{2}$',              'BG 123-AB',  'SRB', '#003399', '#FFFFFF', 220),
    ('AL', '^[A-Z]{2}[0-9]{3}[A-Z]{2}$',                          'AA 123 AA',  'AL',  '#003399', '#FFFFFF', 230),
    ('MK', '^[A-Z]{2}[0-9]{3,4}[A-Z]{2}$',                        'SK 1234 AB', 'NMK', '#003399', '#FFFFFF', 240),
    ('BA', '^[A-Z][0-9]{2}[A-Z][0-9]{3}$',                        'A12-B-345',  'BIH', '#003399', '#FFFFFF', 250),
    ('MD', '^[A-Z]{3}[0-9]{3}$',                                  'ABC 123',    'MD',  '#003399', '#FFFFFF', 260),
    ('BY', '^[0-9]{4}[A-Z]{2}[0-9]$',                             '1234 AB-7',  'BY',  '#FFFFFF', '#FFFFFF', 270),
    ('AM', '^[0-9]{2}[A-Z]{2}[0-9]{3}$',                          '12 AB 345',  'AM',  '#FFFFFF', '#FFFFFF', 280),
    ('KZ', '^[0-9]{3}[A-Z]{2,3}[0-9]{2}$',                        '123 ABC 02', 'KZ',  '#FFFFFF', '#FFFFFF', 290),
    ('UZ', '^([0-9]{2}[A-Z][0-9]{3}[A-Z]{2}|[0-9]{5}[A-Z]{3})$',  '01 A 123 BC','UZ',  '#FFFFFF', '#FFFFFF', 300),
    ('TM', '^[A-Z]{2}[0-9]{4}[A-Z]{2}$',                          'AG 1234 AB', 'TM',  '#FFFFFF', '#FFFFFF', 310),
    ('IQ', '^[0-9A-Z\p{Arabic}]{2,10}$',                          '12345 A',    'IRQ', '#FFFFFF', '#FFFFFF', 320),
    ('IR', '^[0-9A-Z\p{Arabic}]{2,10}$',                          '12 A 345 67','IR',  '#003399', '#FFFFFF', 330),
    ('AE', '^[A-Z]{0,2}[0-9]{1,5}$',                              'A 12345',    'UAE', '#FFFFFF', '#FFFFFF', 340),
    ('SA', '^[0-9]{1,4}[A-Z\p{Arabic}]{3}$',                      '1234 ABC',   'KSA', '#FFFFFF', '#FFFFFF', 350),
    ('QA', '^[0-9]{1,6}$',                                        '123456',     'Q',   '#FFFFFF', '#FFFFFF', 360),
    ('KW', '^[0-9]{2,7}$',                                        '12 34567',   'KWT', '#FFFFFF', '#FFFFFF', 370),
    ('SE', '^[A-Z]{3}[0-9]{2}[A-Z0-9]$',                          'ABC 12A',    'S',   '#003399', '#FFFFFF', 380),
    ('DK', '^[A-Z]{2}[0-9]{5}$',                                  'AB 12 345',  'DK',  '#003399', '#FFFFFF', 390),
    ('NO', '^[A-Z]{2}[0-9]{4,5}$',                                'AB 12345',   'N',   '#003399', '#FFFFFF', 400),
    ('US', '^[A-Z0-9]{2,8}$',                                     'ABC1234',    'USA', '#FFFFFF', '#FFFFFF', 410),
    ('IL', '^[0-9]{7,8}$',                                        '123-45-678', 'IL',  '#003399', '#FFCC00', 420)
) AS v (iso2, regex, example, label, strip, bg, sort)
JOIN countries c ON c.iso2 = v.iso2
ON CONFLICT (country_id) DO NOTHING;

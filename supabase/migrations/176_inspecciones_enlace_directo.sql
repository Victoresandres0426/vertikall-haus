-- El enlace de solicitud apuntaba a la portada de Building; ahora va directo a
-- programar inspecciones de Miami-Dade (pide # de permiso + código de 3 dígitos).
ALTER TABLE proyecto_permisos
  ALTER COLUMN url_solicitud SET DEFAULT 'https://www.miamidade.gov/Apps/RER/ePermittingMenu/Home/Permits';

UPDATE proyecto_permisos
SET url_solicitud = 'https://www.miamidade.gov/Apps/RER/ePermittingMenu/Home/Permits'
WHERE url_solicitud IN ('https://www.miamidade.gov/building', 'https://www.miamidade.gov/global/economy/building/home.page');

NOTIFY pgrst, 'reload schema';

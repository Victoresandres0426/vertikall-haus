-- ============================================================
-- 165 — Portal cliente: permitir firmar/ver las FOTOS del proyecto
-- ============================================================
-- cliente_ver_fotos() (migración 103) devuelve las filas de fotos, pero el
-- portal firma cada URL con el cliente de Supabase del usuario, y desde la
-- migración 118/119 ninguna política de storage.objects deja al rol
-- 'cliente' leer el bucket 'proyecto-archivos' -- por eso la galería salía
-- vacía. Se agrega SOLO la carpeta 'fotos' de SU proyecto (planos,
-- contratos y otros siguen sin ser visibles para el cliente).
-- ============================================================

DROP POLICY IF EXISTS "cliente_ve_fotos_proyecto" ON storage.objects;
CREATE POLICY "cliente_ve_fotos_proyecto" ON storage.objects
  FOR SELECT USING (
    bucket_id = 'proyecto-archivos' AND
    get_rol_usuario() = 'cliente' AND
    (storage.foldername(name))[1]::uuid = get_proyecto_cliente() AND
    (storage.foldername(name))[2] = 'fotos'
  );

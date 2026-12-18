-- ============================================================
-- 169 — El subcontratista puede subir fotos al proyecto
-- ============================================================
-- Solo la carpeta 'fotos' de SU proyecto (planos, contratos y otros siguen
-- fuera de su alcance). También puede ver la carpeta 'fotos' para que la
-- galería del portal le firme las URLs (igual que el cliente, migración 165).
-- ============================================================

DROP POLICY IF EXISTS "sub_ve_fotos_proyecto" ON storage.objects;
CREATE POLICY "sub_ve_fotos_proyecto" ON storage.objects
  FOR SELECT USING (
    bucket_id = 'proyecto-archivos' AND
    get_rol_usuario() = 'subcontratista' AND
    (storage.foldername(name))[1]::uuid = get_proyecto_cliente() AND
    (storage.foldername(name))[2] = 'fotos'
  );

DROP POLICY IF EXISTS "sub_sube_fotos_proyecto" ON storage.objects;
CREATE POLICY "sub_sube_fotos_proyecto" ON storage.objects
  FOR INSERT WITH CHECK (
    bucket_id = 'proyecto-archivos' AND
    get_rol_usuario() = 'subcontratista' AND
    (storage.foldername(name))[1]::uuid = get_proyecto_cliente() AND
    (storage.foldername(name))[2] = 'fotos'
  );

DROP POLICY IF EXISTS "sub_inserta_metadata_fotos" ON proyecto_archivos;
CREATE POLICY "sub_inserta_metadata_fotos" ON proyecto_archivos
  FOR INSERT WITH CHECK (
    get_rol_usuario() = 'subcontratista' AND
    proyecto_id = get_proyecto_cliente() AND
    categoria = 'fotos' AND
    subido_por = auth.uid()
  );

NOTIFY pgrst, 'reload schema';

-- El colaborador externo veía las carpetas de fotos pero no las imágenes:
-- su política de storage solo cubría planos/documentos_colaborador.
DROP POLICY IF EXISTS "colaborador_ve_fotos_proyecto" ON storage.objects;
CREATE POLICY "colaborador_ve_fotos_proyecto" ON storage.objects
  FOR SELECT USING (
    bucket_id = 'proyecto-archivos' AND
    get_rol_usuario() = 'colaborador_externo' AND
    (storage.foldername(name))[1]::uuid = get_proyecto_cliente() AND
    (storage.foldername(name))[2] = 'fotos'
  );

NOTIFY pgrst, 'reload schema';

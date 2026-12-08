ALTER TABLE public.cursos DROP CONSTRAINT IF EXISTS cursos_tipo_check;

ALTER TABLE public.cursos
  ADD CONSTRAINT cursos_tipo_check
  CHECK (tipo = ANY (ARRAY['curso'::text, 'clase_en_vivo'::text, 'aula'::text]));
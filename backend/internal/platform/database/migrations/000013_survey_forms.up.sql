-- A survey is a form with several questions instead of one choice question. The form is one document, because it is
-- edited as a whole and never changes after the start. The previous release still runs while this is applied, so
-- multiple_choice, options and answer_options are only unused from now on.
ALTER TABLE surveys.surveys
    ADD COLUMN form jsonb NOT NULL DEFAULT '[]',
    ALTER COLUMN multiple_choice SET DEFAULT false;
ALTER TABLE surveys.answers ADD COLUMN content jsonb NOT NULL DEFAULT '[]';

UPDATE surveys.surveys s
SET form = jsonb_build_array(jsonb_build_object(
    'id', s.id, 'type', 'choice', 'title', 'Deine Antwort', 'required', true, 'multiple', s.multiple_choice,
    'options', (SELECT jsonb_agg(jsonb_build_object('id', o.id, 'label', o.label) ORDER BY o.position) FROM surveys.options o WHERE o.survey_id = s.id)));
UPDATE surveys.answers a
SET content = jsonb_build_array(jsonb_build_object(
    'questionId', a.survey_id,
    'optionIds', (SELECT jsonb_agg(c.option_id ORDER BY o.position) FROM surveys.answer_options c JOIN surveys.options o ON o.id = c.option_id WHERE c.answer_id = a.id)));

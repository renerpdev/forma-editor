CREATE INDEX form_submission_form_history
ON form_submissions(site_id, form_name, created_at DESC, id DESC);

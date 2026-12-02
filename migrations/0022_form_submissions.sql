CREATE TABLE form_submissions (
  id TEXT PRIMARY KEY NOT NULL,
  site_id TEXT NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
  request_id TEXT NOT NULL,
  request_hash TEXT NOT NULL,
  proof_hash TEXT,
  form_name TEXT NOT NULL,
  page_path TEXT NOT NULL,
  fields TEXT NOT NULL CHECK(json_type(fields)='object'),
  created_at INTEGER NOT NULL,
  source_host TEXT NOT NULL,
  source_project TEXT NOT NULL,
  source_account TEXT NOT NULL,
  source_team TEXT NOT NULL,
  delivery_status TEXT NOT NULL CHECK(delivery_status IN ('stored','pending','sent','failed')),
  delivery_payload TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  first_attempt_at INTEGER,
  due_at INTEGER NOT NULL DEFAULT 0,
  lease TEXT,
  UNIQUE(site_id,request_id)
);
CREATE UNIQUE INDEX form_submission_proofs ON form_submissions(site_id,proof_hash) WHERE proof_hash IS NOT NULL;
CREATE INDEX form_submission_history ON form_submissions(site_id,created_at DESC,id DESC);
CREATE INDEX form_deliveries_due ON form_submissions(due_at,id) WHERE delivery_status='pending';

-- A live release records the alias actually assigned by Vercel. A selected domain
-- in hosting settings may not have been published yet. Archiving retains releases.
CREATE INDEX live_releases_by_domain ON live_releases(domain,site_id);
CREATE VIEW form_domain_releases AS
SELECT l.site_id,l.domain AS host,h.project_id,h.account_id,h.team_id
FROM live_releases l JOIN releases r ON r.id=l.release_id AND r.site_id=l.site_id AND r.env=l.env
JOIN managed_hosting h ON h.site_id=l.site_id AND h.project_id=r.link
JOIN sites s ON s.id=l.site_id JOIN workspaces w ON w.id=s.workspace_id JOIN user owner ON owner.id=w.owner
WHERE l.env IN ('production','preview') AND l.domain!='' AND r.state='ready' AND r.withdraws IS NULL
  AND r.remote_id!='' AND h.state='ready' AND h.remote_deleted=0
  AND h.project_id!='' AND h.account_id!='' AND (h.team_id='' OR h.team_id=h.account_id)
  AND NOT EXISTS(SELECT 1 FROM deleted_sites d WHERE d.site_id=s.id)
  AND NOT EXISTS(SELECT 1 FROM account_deletions a WHERE a.user_id=w.owner AND a.state='processing');

-- An alias can serve only one Vercel project. Conflicting records cannot grant either site access.
CREATE VIEW form_publication_origins AS
SELECT current.site_id,current.host,current.project_id,current.account_id,current.team_id FROM form_domain_releases current
WHERE NOT EXISTS(SELECT 1 FROM form_domain_releases other WHERE other.host=current.host AND other.site_id!=current.site_id);

-- Consent must survive continuously until dispatch. Reconnecting a notification
-- target later must never revive messages queued under its previous credentials.
CREATE TRIGGER revoke_form_delivery_settings AFTER UPDATE OF apps,secrets,forms ON site_integrations
WHEN json_extract(OLD.forms,'$.enabled') IS NOT json_extract(NEW.forms,'$.enabled')
  OR json_extract(OLD.forms,'$.delivery') IS NOT json_extract(NEW.forms,'$.delivery')
  OR json_extract(OLD.forms,'$.recipient') IS NOT json_extract(NEW.forms,'$.recipient')
  OR json_extract(OLD.apps,'$.resend.sender') IS NOT json_extract(NEW.apps,'$.resend.sender')
  OR json_extract(OLD.secrets,'$.resend') IS NOT json_extract(NEW.secrets,'$.resend')
BEGIN
  UPDATE form_submissions SET delivery_status='failed',delivery_payload=NULL
  WHERE site_id=OLD.site_id AND delivery_status='pending';
END;
CREATE TRIGGER revoke_removed_form_settings AFTER DELETE ON site_integrations BEGIN
  UPDATE form_submissions SET delivery_status='failed',delivery_payload=NULL
  WHERE site_id=OLD.site_id AND delivery_status='pending';
END;

CREATE TRIGGER revoke_form_hosting AFTER UPDATE OF state,project_id,account_id,team_id,remote_deleted ON managed_hosting
WHEN OLD.state='ready' AND (NEW.state!='ready' OR OLD.project_id IS NOT NEW.project_id
  OR OLD.account_id IS NOT NEW.account_id OR OLD.team_id IS NOT NEW.team_id OR NEW.remote_deleted=1)
BEGIN
  UPDATE form_submissions SET delivery_status='failed',delivery_payload=NULL
  WHERE site_id=OLD.site_id AND delivery_status='pending';
END;
CREATE TRIGGER revoke_withdrawn_form_origin AFTER DELETE ON live_releases BEGIN
  UPDATE form_submissions SET delivery_status='failed',delivery_payload=NULL
  WHERE site_id=OLD.site_id AND source_host=OLD.domain AND delivery_status='pending'
    AND NOT EXISTS(SELECT 1 FROM form_publication_origins o WHERE o.site_id=OLD.site_id AND o.host=OLD.domain
      AND o.project_id=form_submissions.source_project AND o.account_id=form_submissions.source_account AND o.team_id=form_submissions.source_team);
END;

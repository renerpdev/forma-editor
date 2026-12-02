UPDATE managed_hosting SET staging_domain='@vercel-preview' WHERE state='ready' AND staging_domain='';

-- Automatic previews have a stable CMS queue but a new visitor origin on every deployment.
DROP VIEW form_domain_releases;
CREATE VIEW form_domain_releases AS
SELECT l.site_id,
  CASE WHEN l.env='preview' AND l.domain='@vercel-preview' THEN r.host ELSE l.domain END AS host,
  h.project_id,h.account_id,h.team_id
FROM live_releases l JOIN releases r ON r.id=l.release_id AND r.site_id=l.site_id AND r.env=l.env
JOIN managed_hosting h ON h.site_id=l.site_id AND h.project_id=r.link
JOIN sites s ON s.id=l.site_id JOIN workspaces w ON w.id=s.workspace_id JOIN user owner ON owner.id=w.owner
WHERE l.env IN ('production','preview') AND l.domain!='' AND r.state='ready' AND r.withdraws IS NULL
  AND r.remote_id!='' AND h.state='ready' AND h.remote_deleted=0
  AND h.project_id!='' AND h.account_id!='' AND (h.team_id='' OR h.team_id=h.account_id)
  AND NOT EXISTS(SELECT 1 FROM deleted_sites d WHERE d.site_id=s.id)
  AND NOT EXISTS(SELECT 1 FROM account_deletions a WHERE a.user_id=w.owner AND a.state='processing');

DROP TRIGGER revoke_withdrawn_form_origin;
CREATE TRIGGER revoke_withdrawn_form_origin AFTER DELETE ON live_releases BEGIN
  UPDATE form_submissions SET delivery_status='failed',delivery_payload=NULL
  WHERE site_id=OLD.site_id AND delivery_status='pending'
    AND source_host=CASE WHEN OLD.env='preview' AND OLD.domain='@vercel-preview'
        THEN (SELECT host FROM releases WHERE id=OLD.release_id) ELSE OLD.domain END
    AND NOT EXISTS(SELECT 1 FROM form_publication_origins o WHERE o.site_id=OLD.site_id AND o.host=form_submissions.source_host
      AND o.project_id=form_submissions.source_project AND o.account_id=form_submissions.source_account AND o.team_id=form_submissions.source_team);
END;
CREATE TRIGGER revoke_replaced_preview_form_origin AFTER UPDATE OF release_id ON live_releases
WHEN OLD.env='preview' AND OLD.domain='@vercel-preview' AND OLD.release_id!=NEW.release_id BEGIN
  UPDATE form_submissions SET delivery_status='failed',delivery_payload=NULL
  WHERE site_id=OLD.site_id AND delivery_status='pending' AND source_host=(SELECT host FROM releases WHERE id=OLD.release_id)
    AND NOT EXISTS(SELECT 1 FROM form_publication_origins o WHERE o.site_id=OLD.site_id AND o.host=form_submissions.source_host
      AND o.project_id=form_submissions.source_project AND o.account_id=form_submissions.source_account AND o.team_id=form_submissions.source_team);
END;

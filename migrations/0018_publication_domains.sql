-- NULL identifies deployments submitted before Forma could target a single domain.
ALTER TABLE releases ADD COLUMN target_domain TEXT;
UPDATE releases SET target_domain=(
  SELECT h.domain FROM managed_hosting h WHERE h.site_id=releases.site_id AND h.project_id=releases.link
) WHERE env='production' AND state IN ('queued','building') AND remote_id IS NULL AND withdraws IS NULL;
UPDATE releases SET target_domain=(SELECT r.host FROM releases r WHERE r.id=releases.withdraws)
WHERE env='production' AND withdraws IS NOT NULL;

CREATE TABLE live_release_domains (
  site_id TEXT NOT NULL REFERENCES sites(id),
  env TEXT NOT NULL,
  release_id TEXT NOT NULL REFERENCES releases(id),
  domain TEXT NOT NULL DEFAULT '',
  PRIMARY KEY(site_id,env,domain)
);
INSERT INTO live_release_domains(site_id,env,release_id,domain)
SELECT l.site_id,l.env,l.release_id,CASE WHEN l.env='production' THEN lower(coalesce(r.host,'')) ELSE '' END
FROM live_releases l JOIN releases r ON r.id=l.release_id;
DROP TABLE live_releases;
ALTER TABLE live_release_domains RENAME TO live_releases;

-- Dashboards need one link per site, including when more than one domain is live.
CREATE VIEW site_production_links AS
SELECT l.site_id,CASE WHEN length(r.host)>0 THEN coalesce(nullif(l.domain,''),r.host) END AS host,
  max(coalesce(r.ready_at,r.updated)) OVER (PARTITION BY l.site_id) AS published_at,
  row_number() OVER (PARTITION BY l.site_id ORDER BY
    (coalesce(nullif(l.domain,''),r.host,'')=h.domain) DESC,coalesce(r.ready_at,r.updated) DESC,r.id,l.domain) AS position
FROM live_releases l JOIN releases r ON r.id=l.release_id AND r.site_id=l.site_id AND r.env=l.env
JOIN managed_hosting h ON h.site_id=l.site_id AND h.project_id=r.link
WHERE l.env='production' AND r.state='ready' AND h.state='ready' AND h.team_id IS NOT NULL AND h.account_id IS NOT NULL;

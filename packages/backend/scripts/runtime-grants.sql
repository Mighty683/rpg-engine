-- Run as the migration/schema owner after migrations. Set app_schema and app_role via psql -v.
-- The login role must already exist and must not own objects or inherit elevated privileges.
\set ON_ERROR_STOP on
BEGIN;
GRANT USAGE ON SCHEMA :"app_schema" TO :"app_role";
GRANT SELECT, INSERT ON :"app_schema".accounts TO :"app_role";
GRANT UPDATE (agent_auto_approval, agent_approval_revision, mcp_auto_approval, mcp_approval_revision) ON :"app_schema".accounts TO :"app_role";
GRANT SELECT, INSERT, DELETE ON :"app_schema".sessions TO :"app_role";
GRANT SELECT, INSERT, UPDATE (revoked_at) ON :"app_schema".mcp_api_keys TO :"app_role";
GRANT SELECT, INSERT, DELETE, UPDATE (applied_at, receipt) ON :"app_schema".mcp_action_proposals TO :"app_role";
GRANT SELECT, INSERT, UPDATE, DELETE ON :"app_schema".sign_in_attempts TO :"app_role";
-- UPDATE on games is also required for SELECT FOR UPDATE in the game lock.
GRANT SELECT, INSERT, UPDATE ON :"app_schema".games TO :"app_role";
GRANT SELECT, INSERT, UPDATE ON :"app_schema".players TO :"app_role";
GRANT SELECT, INSERT, UPDATE, DELETE ON :"app_schema".characters, :"app_schema".character_classes, :"app_schema".character_skills, :"app_schema".character_equipment, :"app_schema".invitations TO :"app_role";
GRANT SELECT, INSERT ON :"app_schema".character_create_requests TO :"app_role";
GRANT SELECT, INSERT, UPDATE ON :"app_schema".throws TO :"app_role";
GRANT SELECT, INSERT, UPDATE ON :"app_schema".class_templates TO :"app_role";
GRANT SELECT, INSERT ON :"app_schema".game_classes, :"app_schema".game_class_skills, :"app_schema".class_create_requests TO :"app_role";
GRANT UPDATE, DELETE ON :"app_schema".game_classes, :"app_schema".game_class_skills TO :"app_role";
GRANT SELECT, INSERT, DELETE ON :"app_schema".character_class_levels, :"app_schema".character_skill_ranks TO :"app_role";
GRANT SELECT, INSERT, UPDATE, DELETE ON :"app_schema".npcs TO :"app_role";
GRANT SELECT, INSERT, DELETE ON :"app_schema".npc_attacks TO :"app_role";
GRANT SELECT, INSERT ON :"app_schema".npc_create_requests, :"app_schema".agent_turns TO :"app_role";
-- Entries have no DELETE grant: sharing and deletion stay outside the notes feature.
GRANT SELECT, INSERT, UPDATE ON :"app_schema".game_note_entries TO :"app_role";
-- Passage sets are replaced by transactional DELETE + INSERT; stored vectors are never updated.
GRANT SELECT, INSERT, DELETE ON :"app_schema".game_note_passages TO :"app_role";
GRANT USAGE ON SEQUENCE :"app_schema".agent_turns_sequence_seq TO :"app_role";
COMMIT;

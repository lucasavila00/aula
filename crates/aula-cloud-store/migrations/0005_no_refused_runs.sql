-- A build over the hourly limit waits with no run, so no run is refused.

UPDATE runs SET state = 'stopped' WHERE state = 'refused';
ALTER TABLE runs DROP CONSTRAINT runs_state_check;
ALTER TABLE runs ADD CONSTRAINT runs_state_check CHECK (state IN ('queued', 'running', 'passed', 'failed', 'stopped'));

-- A download has the `localId` of its video, which finds the video in the build of the download.
ALTER TABLE downloads RENAME COLUMN video TO local_id;

import { resolve } from 'node:path';

/** The CA of Amazon RDS in Frankfurt, as the images have it: a real file for settings in tests. */
export const RDS_CA_FILE = resolve(import.meta.dirname, '../../../certs/rds-eu-central-1.pem');

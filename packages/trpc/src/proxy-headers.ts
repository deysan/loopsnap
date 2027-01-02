/**
 * How the web app proves to the API that a request comes from it, and says for whom (T-13.9). Two headers
 * of our own: CloudFront, between the two, appends to `X-Forwarded-For` and removes `X-Real-IP`.
 *
 * Not part of `./schemas`, which the browser loads: nothing there should know these names.
 */
export const PROXY_SECRET_HEADER = 'x-loopsnap-proxy-secret';
export const CLIENT_IP_HEADER = 'x-loopsnap-client-ip';

/**
 * What both sides accept as `PROXY_SECRET`. Visible ASCII, or it could not be sent in a header; without a
 * comma, because that joins two values of one header.
 */
export const PROXY_SECRET_PATTERN = /^[\x21-\x2b\x2d-\x7e]{32,256}$/;

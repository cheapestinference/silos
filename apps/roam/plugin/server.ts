// Roam refuses any Host that no plugin allows (its guard against DNS rebinding).
// This allows exactly the public host name (ROAM_PUBLIC_HOST, else Railway's domain), plus ROAM_EXTRA_HOSTS.
import { contribute, defineFacet } from "@earendil-works/pi-roam/v1";
import { Http, PublicAddresses } from "@earendil-works/pi-roam/v1/server";
import { publicHostPlugin } from "./plugin.ts";

const hosts = [process.env.ROAM_PUBLIC_HOST || process.env.RAILWAY_PUBLIC_DOMAIN, ...(process.env.ROAM_EXTRA_HOSTS ?? "").split(",")]
	.map((host) => (host ?? "").trim().toLowerCase())
	.filter((host) => /^[a-z0-9.-]+$/.test(host));

export default defineFacet((host) => {
	contribute(host, publicHostPlugin.id("admission"), (self) => {
		self.contribute(Http, { hosts });
		// Invite and device links open at the first host.
		self.contribute(PublicAddresses, hosts[0] === undefined ? null : { kind: "host", origin: `https://${hosts[0]}` });
	});
});

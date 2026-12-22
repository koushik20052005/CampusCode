import crypto from "crypto";
// TOTP (RFC6238) for partner accounts. Secret encrypted at rest
// with AES-256-GCM key derived from JWT_SECRET.
const B32="ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
export function base32Encode(buf){let bits=0,val=0,out="";for(const b of buf){val=(val<<8)|b;bits+=8;while(bits>=5){out+=B32[(val>>>(bits-5))&31];bits-=5;}}if(bits>0)out+=B32[(val<<(5-bits))&31];return out;}
export function base32Decode(s){let bits=0,val=0;const out=[];for(const c of String(s).toUpperCase().replace(/[^A-Z2-7]/g,"")){val=(val<<5)|B32.indexOf(c);bits+=5;if(bits>=8){out.push((val>>>(bits-8))&255);bits-=8;}}return Buffer.from(out);}
export function generateTotpSecret(){return base32Encode(crypto.randomBytes(20));}
function codeFor(secret,counter){const key=base32Decode(secret);const msg=Buffer.alloc(8);msg.writeBigUInt64BE(BigInt(counter));const h=crypto.createHmac("sha1",key).update(msg).digest();const o=h[h.length-1]&15;const bin=((h[o]&127)<<24)|((h[o+1]&255)<<16)|((h[o+2]&255)<<8)|(h[o+3]&255);return String(bin%1000000).padStart(6,"0");}
export function verifyTotp(secret,code){const clean=String(code||"").replace(/\D/g,"");if(clean.length!==6||!secret)return false;const counter=Math.floor(Date.now()/30000);for(const d of[-1,0,1]){const exp=codeFor(secret,counter+d);if(crypto.timingSafeEqual(Buffer.from(exp),Buffer.from(clean)))return true;}return false;}
const key=()=>crypto.createHash("sha256").update(String(process.env.JWT_SECRET||"")).digest();
export function encryptSecret(secret){const iv=crypto.randomBytes(12);const c=crypto.createCipheriv("aes-256-gcm",key(),iv);const enc=Buffer.concat([c.update(secret,"utf8"),c.final()]);return [iv.toString("base64"),c.getAuthTag().toString("base64"),enc.toString("base64")].join(".");}
export function decryptSecret(stored){try{const[iv,tag,enc]=String(stored).split(".").map(x=>Buffer.from(x,"base64"));const d=crypto.createDecipheriv("aes-256-gcm",key(),iv);d.setAuthTag(tag);return Buffer.concat([d.update(enc),d.final()]).toString("utf8");}catch{return null;}}
export function otpauthUrl(secret,label){return `otpauth://totp/${encodeURIComponent("CampusCode:"+label)}?secret=${secret}&issuer=CampusCode&digits=6&period=30`;}

"use strict";
const providers=Object.freeze({
 opencode:Object.freeze({label:"OpenCode",binary:"opencode",args:Object.freeze(["acp"])}),
 codex:Object.freeze({label:"Codex",binary:"codex-acp",args:Object.freeze([])}),
 claude:Object.freeze({label:"Claude Code",binary:"claude-agent-acp",args:Object.freeze([])})
});
function providerSpec(id){if(typeof id!=="string"||!Object.hasOwn(providers,id))throw Error("Unsupported managed provider. Choose opencode, codex or claude.");return providers[id];}
module.exports={providers,providerSpec};

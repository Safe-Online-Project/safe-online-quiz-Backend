function effectiveRole(membershipRole, isPlatformOwner) {
  return isPlatformOwner ? 'platform_admin' : membershipRole;
}

module.exports = { effectiveRole };
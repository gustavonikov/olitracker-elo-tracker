/**
 * Navigation Service
 * Centralizes all direct window.location manipulations for better testability.
 */
(function() {
  const NavigationService = {
    /**
     * Redirects to the login page with optional redirect and reason parameters.
     * @param {string} redirect - The path to return to after login.
     * @param {string} reason - The reason for redirection (e.g., 'expired').
     */
    redirectToLogin: function(redirect, reason) {
      const url = `/login?redirect=${redirect}${reason}`;
      window.location.href = url;
    },

    /**
     * Returns the current full search string.
     */
    getSearch: function() {
      return window.location.search;
    },

    /**
     * Returns the current pathname.
     */
    getPathname: function() {
      return window.location.pathname;
    }
  };

  // Expose to global window object
  window.NavigationService = NavigationService;
})();

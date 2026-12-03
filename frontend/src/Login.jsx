import ArenaAuth from "./ArenaAuth";

/* /login renders the wired arena auth card (login view). The old
   campus-login form + Login.css are retired; see ArenaAuth.jsx. */
function Login() {
  return <ArenaAuth initialMode="login" />;
}

export default Login;

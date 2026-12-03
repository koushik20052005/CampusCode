import ArenaAuth from "./ArenaAuth";

/* /register and /signup render the wired arena auth card (register
   view). The old campus-register form + Register.css are retired;
   see ArenaAuth.jsx. */
function Register() {
  return <ArenaAuth initialMode="register" />;
}

export default Register;

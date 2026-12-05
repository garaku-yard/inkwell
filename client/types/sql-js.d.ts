/** Node-capable sql.js build (loads the `.wasm` from disk); used by tests. */
declare module "sql.js/dist/sql-wasm.js" {
  import initSqlJs from "sql.js"
  export default initSqlJs
}

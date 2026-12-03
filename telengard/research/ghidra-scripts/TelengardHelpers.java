import ghidra.app.script.GhidraScript;
import ghidra.program.model.listing.*;
import java.nio.file.*;
import java.util.*;
public class TelengardHelpers extends GhidraScript {
 public void run() throws Exception {
  long[] entries={38914,38991,39004,39043,39082};
  for(long n:entries){disassemble(toAddr(n));createFunction(toAddr(n),"Telengard_"+n);}
  List<String> lines=new ArrayList<>();
  InstructionIterator it=currentProgram.getListing().getInstructions(true);
  while(it.hasNext()){Instruction ins=it.next();lines.add(ins.getAddress()+" "+ins.toString());}
  Files.write(Paths.get(getScriptArgs()[0]),lines);
 }
}

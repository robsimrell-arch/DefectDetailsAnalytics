import sys
import os
import time
from pfs import *

# values read in from an INI file
# pfsServer = '167.67.4.155'
pfsServer = 'localhost'
pfsDatabase = 'PFSMNP4'
operationCodes = ['T_FCT2', 'T_FCT']
workCenter = 'E07102'

# create a PfsClient object
pfsClient = PfsClient(pfsServer, pfsDatabase, workCenter)

# a dictionary to hold the request values
requestData = dict([])

loginSuccessful = False
while not loginSuccessful:
	os.system("cls")
	
	# prompt the operator for the input information
	sys.stdout.write("Enter your user id: ")
	sys.stdout.flush()
	requestData['USER_ID'] = sys.stdin.readline().strip()
	
	sys.stdout.write("Enter your password: ")
	sys.stdout.flush()
	requestData['PASSWORD'] = sys.stdin.readline().strip()
	
	sys.stdout.write("Enter the Production Order: ")
	sys.stdout.flush()
	requestData['PRODUCTION_ORDER'] = sys.stdin.readline().strip()
	optionNumber = 1
	
	sys.stdout.write("Select an operation code\n")
	sys.stdout.flush()
	for opCode in operationCodes:
		sys.stdout.write("    " + str(optionNumber) + ") " + opCode + '\n')
		optionNumber += 1
	sys.stdout.write("    " + str(optionNumber) + ") Enter a different operation code\n")
	sys.stdout.flush()
	choiceNumber = int(sys.stdin.readline().strip())
	# DEBUG: need to validate the input and make the user try again if it is bad
	if choiceNumber == optionNumber:
		sys.stdout.write("Enter an Operation Code: ")
		sys.stdout.flush()
		requestData['OPERATION_CODE'] = sys.stdin.readline().strip()
	else:
		requestData['OPERATION_CODE'] = operationCodes[choiceNumber-1]
		
	#os.system("cls")
	sys.stdout.write("Sending PFS Login request...\n\n")
	sys.stdout.flush()
	try:
		loginSuccessful = pfsClient.pfs_login(requestData)
	except PfsErrorException as ex:
		sys.stdout.write(ex.parameter)
		sys.stdout.write('\n\nContact an engineer or technician if this problem persists\n')
		sys.stdout.write('Press [Enter] to exit program')
		sys.stdout.flush()
		sys.stdin.readline()
		sys.exit(1)
	except PfsFailureException as ex:
		sys.stdout.write(ex.parameter)
		sys.stdout.write("\n\nWould you like to try again? [y\\n]: ")
		sys.stdout.flush()
		answer = sys.stdin.readline().strip()
		if answer != 'y':
			break
		
testingBoards = loginSuccessful
while testingBoards:
	os.system("cls")
	sys.stdout.write("Enter the serial number of the UUT: ")
	sys.stdout.flush()
	requestData['SERIAL_NUM'] = sys.stdin.readline().strip()
	if requestData['SERIAL_NUM'] == '':
		break
	
	querySuccessful = False
	os.system("cls")
	sys.stdout.write("Sending PFS Query request...\n\n")
	sys.stdout.flush()
	try:
		querySuccessful = pfsClient.pfs_query(requestData)
	except PfsErrorException as ex:
		sys.stdout.write(ex.parameter)
		sys.stdout.write('\n\nContact an engineer or technician if this problem persists\n')
		sys.stdout.write('Press [Enter] to exit program')
		sys.stdout.flush()
		sys.stdin.readline()
		testingBoards = False
	except PfsFailureException as ex:
		sys.stdout.write(ex.parameter)
		sys.stdout.write('\n\nThis board cannont be tested\n')
		sys.stdout.write('Press [Enter] to test the next board')
		sys.stdout.flush()
		sys.stdin.readline()
	except PfsWarningException as ex:
		sys.stdout.write(ex.parameter)
		sys.stdout.write("\n\nWould you like to continue? [y\\n]: ")
		sys.stdout.flush()
		answer = sys.stdin.readline().strip()
		if answer == 'y':
			querySuccessful = True
			
	if querySuccessful:  
		os.system("cls")
		# this is where the test would normally determine the status of the UUT
		# for the sake of this example, we'll just hardcode in a pass
		sys.stdout.write("Testing the UUT")
		sys.stdout.flush()
		for x in [1,2,3]:
			time.sleep(1)
			sys.stdout.write(" .")
			sys.stdout.flush()
		time.sleep(1)
		sys.stdout.write("\n")
		requestData['PASS_FAIL'] = 'P'
		
		os.system("cls")
		sys.stdout.write("Sending PFS Send Results request...\n\n")
		sys.stdout.flush()
		try:
			pfsClient.pfs_send_results(requestData)
		except PfsErrorException as ex:
			sys.stdout.write(ex.parameter)
			sys.stdout.write('\n\nContact an engineer or technician if this problem persists\n')
			sys.stdout.write('Press [Enter] to exit program')
			sys.stdout.flush()
			sys.stdin.readline()
			testingBoards = False
		except PfsFailureException as ex:
			sys.stdout.write(ex.parameter)
			sys.stdout.write('\n\nThe results for this board have not been sent to PFS\n')
			sys.stdout.write('Press [Enter] to test the next board')
			sys.stdout.flush()
			sys.stdin.readline()
		
	
